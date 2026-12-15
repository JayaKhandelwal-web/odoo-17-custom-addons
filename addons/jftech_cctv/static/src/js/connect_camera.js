/** @odoo-module **/
import { Component, onWillStart, onWillUnmount, useState } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const POLL_MS = 3000;
const GIVE_UP_MS = 4 * 60 * 1000;

export class JftechConnectCamera extends Component {
    static template = "jftech_cctv.ConnectCamera";
    static props = ["*"];

    setup() {
        this.rpc = useService("rpc");
        this.action = useService("action");
        this.orm = useService("orm");
        this.state = useState({
            ssid: "", password: "", name: "", showPwd: false, stock: false,
            step: "form", // form | qr | done | failed
            qr: "", code: "", message: "", debug: "", cameraId: null, serial: "",
            waited: 0, manualSerial: "", busy: false, cameras: [], pickedId: "any",
        });
        this.timer = null;
        this.startedAt = 0;
        onWillStart(async () => {
            const r = await this.rpc("/jftech_cctv/connect/cameras", {});
            this.state.cameras = r.cameras || [];
        });
        onWillUnmount(() => { this.run = (this.run || 0) + 1; });
    }

    async generate() {
        this.state.message = "";
        const res = await this.rpc("/jftech_cctv/connect/start", { ssid: this.state.ssid, password: this.state.password, stock: this.state.stock, name: this.state.name });
        if (res.error) {
            this.state.message = res.error;
            return;
        }
        this.baseline = null;
        if (this.state.pickedId === "any") {
            const b = await this.rpc("/jftech_cctv/connect/watch", { baseline: null });
            this.baseline = b.online_ids || [];
        }
        Object.assign(this.state, { qr: res.qr, code: res.code, started: res.started, step: "qr", waited: 0, manualSerial: "" });
        this.startedAt = Date.now();
        this.run = (this.run || 0) + 1;
        this.pollLoop(this.run);
    }

    async pollLoop(runId) {
        // wait on the pairing server back-to-back, so a report from the camera is never missed between checks
        while (runId === this.run && this.state.step === "qr") {
            this.state.waited = Math.round((Date.now() - this.startedAt) / 1000);
            if (Date.now() - this.startedAt > (this.state.stock ? GIVE_UP_MS : GIVE_UP_MS * 2)) {
                this.state.step = "failed";
                this.state.message = this.state.stock
                    ? "The camera did not report in time. If the camera said it joined the WiFi, enter its serial number below. Otherwise check the WiFi name and password and try again."
                    : "The camera has not reported in yet. If it said it joined the WiFi, it may still be finishing its setup: open Cofe CCTV > Cameras in a minute, it will appear there by itself. Otherwise check the WiFi name and password and try again.";
                return;
            }
            let res;
            try {
                if (this.state.pickedId === "any") {
                    // cameras on the original firmware report through the JFTECH cloud; ours report through their
                    // enrolment, which uses the one-time code inside the QR
                    res = this.state.stock
                        ? await this.rpc("/jftech_cctv/connect/watch", { baseline: this.baseline })
                        : await this.rpc("/jftech_cctv/connect/check", { code: this.state.code, name: this.state.name, started: this.state.started });
                } else if (this.state.pickedId) {
                    res = await this.rpc("/jftech_cctv/connect/online", { camera_id: this.state.pickedId });
                } else {
                    res = await this.rpc("/jftech_cctv/connect/check", { code: this.state.code, name: this.state.name, started: this.state.started });
                }
            } catch (e) {
                await new Promise((r) => setTimeout(r, 2000));
                continue;
            }
            if (runId !== this.run) {
                return;
            }
            if (res.status === "done") {
                Object.assign(this.state, { step: "done", cameraId: res.camera_id, serial: res.serial, cameraName: res.name || "",
                    message: this.state.pickedId
                        ? `${res.name} is online and ready in Odoo.`
                        : `Success! ${res.name || "The camera"} is connected to the WiFi and added to Odoo.` });
            } else if (res.status === "bind_failed" || res.status === "error") {
                Object.assign(this.state, { step: "failed", serial: res.serial || "", message: res.message || "Something went wrong." });
            } else if (res.status === "unknown") {
                Object.assign(this.state, { step: "failed", debug: res.raw,
                    message: "The camera answered, but I could not read its serial number from the reply. Enter the serial number below." });
            } else {
                await new Promise((r) => setTimeout(r, this.state.stock ? (this.state.pickedId ? 3000 : 300) : 2000));
            }
        }
    }

    async addBySerial() {
        this.state.busy = true;
        const res = await this.rpc("/jftech_cctv/connect/bind_serial", { serial: this.state.manualSerial, name: this.state.name });
        this.state.busy = false;
        this.run = (this.run || 0) + 1; // stop the waiting loop
        if (res.status === "done") {
            Object.assign(this.state, { step: "done", cameraId: res.camera_id, serial: res.serial,
                message: `Camera ${res.serial} was added to Odoo.` });
        } else {
            Object.assign(this.state, { step: "failed", serial: res.serial || "", message: res.message || "Something went wrong." });
        }
    }

    reset() {
        this.run = (this.run || 0) + 1;
        clearInterval(this.timer);
        Object.assign(this.state, { step: "form", qr: "", code: "", message: "", debug: "" });
    }

    async openLive() {
        const act = await this.orm.call("jftech.camera", "action_live_view", [[this.state.cameraId]]);
        if (act) {
            this.action.doAction(act);
        }
    }

    openCamera() {
        this.action.doAction({ type: "ir.actions.act_window", res_model: "jftech.camera", res_id: this.state.cameraId,
            views: [[false, "form"]], target: "current" });
    }
}

registry.category("actions").add("jftech_cctv.connect_camera", JftechConnectCamera);
