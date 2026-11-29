/** @odoo-module **/
/**
 * Background attachment upload queue.
 *
 * A form saves its record straight away and hands the picked files to this
 * service instead of waiting for them. The files are first written to the
 * browser's IndexedDB, so a page refresh, the back button or a dropped network
 * never loses them; they are uploaded one by one (with retries) and linked to
 * the record. On the next page load any unfinished uploads resume by themselves.
 */
import { Component, reactive, useState, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";
import { RPCError } from "@web/core/network/rpc_service";

const DB_NAME = "sf_upload_queue";
const STORE = "jobs";
const MAX_SERVER_ERRORS = 5;

/* ── tiny IndexedDB wrapper (falls back to memory when IndexedDB is blocked) ── */
let _memJobs = [];
let _memSeq = 1;
let _useMemory = false;

function openDb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function idb(mode, fn) {
    const db = await openDb();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const req = fn(tx.objectStore(STORE));
            tx.oncomplete = () => resolve(req ? req.result : undefined);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

async function storeAll() {
    if (_useMemory) return _memJobs.slice();
    try {
        return await idb("readonly", (s) => s.getAll());
    } catch (e) {
        _useMemory = true;
        return _memJobs.slice();
    }
}
async function storePut(job) {
    if (!_useMemory) {
        try {
            const id = await idb("readwrite", (s) => s.put(job));
            if (id !== undefined) job.id = id;
            return;
        } catch (e) {
            _useMemory = true;
        }
    }
    if (!job.id) job.id = _memSeq++;
    const i = _memJobs.findIndex((j) => j.id === job.id);
    if (i === -1) _memJobs.push(job); else _memJobs[i] = job;
}
async function storeDelete(id) {
    if (!_useMemory) {
        try {
            await idb("readwrite", (s) => s.delete(id));
            return;
        } catch (e) {
            _useMemory = true;
        }
    }
    _memJobs = _memJobs.filter((j) => j.id !== id);
}

/* ── the service ── */
const uploadQueueService = {
    dependencies: ["orm", "notification"],
    start(env, { orm, notification }) {
        const state = reactive({ jobs: 0, files: 0, status: "idle", doneTick: 0, pending: {} });
        let running = false;
        let retryTimer = null;
        let retryDelay = 4000;
        let hadWork = false;
        /* files the user removed while they were still waiting ("model:id:name");
           an upload that is already running must not attach them */
        const cancelled = new Set();
        const keyOf = (job, f) => job.model + ":" + job.resId + ":" + f.name;

        const mine = (jobs) => jobs.filter((j) => j.uid === session.uid);

        async function refresh() {
            const jobs = mine(await storeAll());
            state.jobs = jobs.length;
            state.files = jobs.reduce((n, j) => n + j.files.filter((f) => !f.done).length, 0);
            /* files still waiting, per record ("model:id" -> count): lets screens
               show an "uploading" attachment on the saved entry straight away */
            const pend = {};
            for (const j of jobs) {
                const n = j.files.filter((f) => !f.done).length;
                if (n) pend[j.model + ":" + j.resId] = (pend[j.model + ":" + j.resId] || 0) + n;
            }
            state.pending = pend;
            return jobs;
        }

        function scheduleRetry() {
            clearTimeout(retryTimer);
            retryTimer = setTimeout(run, retryDelay);
            retryDelay = Math.min(retryDelay * 2, 60000);
        }

        function isNetworkError(e) {
            return !(e instanceof RPCError) || (e.message || "").toLowerCase().includes("connection");
        }

        /** Returns true when the job is finished (or dropped), false to retry later. */
        async function processJob(job) {
            for (const f of job.files) {
                if (f.done) continue;
                if (cancelled.has(keyOf(job, f))) {
                    f.done = true; // removed by the user before it started
                    continue;
                }
                try {
                    if (!f.attId) {
                        const created = await orm.create("ir.attachment", [{
                            name: f.name,
                            datas: f.data.split(",")[1],
                            res_model: job.model,
                            res_id: job.resId,
                        }]);
                        f.attId = created[0];
                        await storePut(job); // remember it: a retry must not upload the same file twice
                    }
                    if (cancelled.has(keyOf(job, f))) {
                        // removed while it was uploading: discard what reached the server
                        try { await orm.unlink("ir.attachment", [f.attId]); } catch (e) { /* already gone */ }
                        f.done = true;
                        await storePut(job);
                        await refresh();
                        continue;
                    }
                    /* Fill-ups: a normal user may not write a saved fill-up, so the server links
                       the file for them (jobs queued by older versions have no linkMethod). */
                    const linkMethod = job.linkMethod || (job.model === "simply.fleet.fuel.log" ? "sf_link_attachment" : null);
                    if (linkMethod) {
                        await orm.call(job.model, linkMethod, [job.resId, f.attId]);
                    } else {
                        await orm.write(job.model, [job.resId], { attachment_ids: [[4, f.attId]] });
                    }
                    f.done = true;
                    await storePut(job);
                    await refresh();
                    retryDelay = 4000;
                } catch (e) {
                    if (isNetworkError(e)) {
                        state.status = "offline";
                        return false;
                    }
                    const missing = /does not exist|MissingError/i.test((e.data && (e.data.name + e.data.message)) || e.message || "");
                    job.serverErrors = (job.serverErrors || 0) + 1;
                    if (missing || job.serverErrors >= MAX_SERVER_ERRORS) {
                        notification.add(
                            `Could not upload "${f.name}"${job.label ? " for " + job.label : ""}. Please add the attachment again.`,
                            { type: "warning", sticky: true }
                        );
                        return true; // give up on this job
                    }
                    await storePut(job);
                    state.status = "offline";
                    return false;
                }
            }
            return true;
        }

        async function run() {
            if (running) return;
            running = true;
            try {
                for (;;) {
                    const jobs = await refresh();
                    if (!jobs.length) break;
                    hadWork = true;
                    state.status = "uploading";
                    const job = jobs[0];
                    const finished = await processJob(job);
                    if (!finished) {
                        scheduleRetry();
                        return;
                    }
                    await storeDelete(job.id);
                    state.doneTick++; // lets open lists reload and show the new attachment
                }
                state.status = "idle";
                if (hadWork) {
                    hadWork = false;
                    notification.add("Attachments uploaded.", { type: "success" });
                }
            } finally {
                running = false;
            }
        }

        window.addEventListener("online", () => { retryDelay = 4000; run(); });
        // Resume anything left over from a previous page load.
        setTimeout(() => run(), 1500);

        return {
            state,
            /** Store the files safely first, then upload in the background. */
            async enqueue({ model, resId, files, label, linkMethod }) {
                if (!files || !files.length) return;
                const job = {
                    uid: session.uid,
                    model,
                    resId,
                    label: label || "",
                    linkMethod: linkMethod || "",
                    createdAt: Date.now(),
                    files: files.map((f) => ({
                        name: f.name,
                        data: f.data,
                        mimetype: f.mimetype || ((/^data:([^;,]+)/.exec(f.data || "") || [])[1] || ""),
                        done: false,
                        attId: null,
                    })),
                };
                await storePut(job);
                await refresh();
                run(); // deliberately not awaited
            },
            /** Files of one record that are saved in the browser but not uploaded yet. */
            async getPending(model, resId) {
                const out = [];
                for (const j of mine(await storeAll())) {
                    if (j.model !== model || j.resId !== resId) continue;
                    for (const f of j.files) {
                        if (!f.done) out.push({ name: f.name, data: f.data, mimetype: f.mimetype || "" });
                    }
                }
                return out;
            },
            /** The user removed a still-waiting file: drop it from the queue. */
            async removePending(model, resId, name) {
                cancelled.add(model + ":" + resId + ":" + name);
                for (const j of mine(await storeAll())) {
                    if (j.model !== model || j.resId !== resId) continue;
                    const i = j.files.findIndex((f) => !f.done && f.name === name);
                    if (i === -1) continue;
                    j.files.splice(i, 1);
                    if (j.files.every((f) => f.done)) await storeDelete(j.id); else await storePut(j);
                    break;
                }
                await refresh();
            },
        };
    },
};

registry.category("services").add("sf_upload_queue", uploadQueueService);

/* ── small status badge shown on every screen while uploads are pending ── */
class SfUploadStatus extends Component {
    static template = xml`
        <t t-if="queue.jobs">
            <div class="sf-upq-pill" t-att-class="queue.status === 'offline' ? 'sf-upq-offline' : ''" role="status">
                <span class="sf-upq-spinner" t-if="queue.status !== 'offline'"/>
                <span t-if="queue.status === 'offline'">Waiting for network. <t t-esc="queue.files"/> attachment<t t-if="queue.files !== 1">s</t> will upload automatically.</span>
                <span t-else="">Uploading <t t-esc="queue.files"/> attachment<t t-if="queue.files !== 1">s</t> in the background…</span>
            </div>
        </t>`;
    setup() {
        this.queue = useState(useService("sf_upload_queue").state);
    }
}

registry.category("main_components").add("SfUploadStatus", { Component: SfUploadStatus });
