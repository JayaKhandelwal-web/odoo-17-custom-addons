/** @odoo-module **/
import { Component, onMounted, onWillStart, onWillUnmount, useState } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { loadJS } from "@web/core/assets";

const HLS_JS = "https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js";
const MPEGTS_JS = "https://cdn.jsdelivr.net/npm/mpegts.js@1.8.0/dist/mpegts.js";

export class JftechLiveWall extends Component {
    static template = "jftech_cctv.LiveWall";
    static props = ["*"];

    setup() {
        this.rpc = useService("rpc");
        this.state = useState({ cameras: [], tiles: {}, quality: {} });
        this.forced = {};
        this.players = {};
        this.timers = {};
        this.retries = {};
        this.offlineTimers = {};
        onWillStart(async () => {
            await Promise.all([loadJS(HLS_JS), loadJS(MPEGTS_JS)]);
            const ids = (this.props.action.params || {}).camera_ids;
            this.state.cameras = await this.rpc("/jftech_cctv/cameras", { camera_ids: ids });
        });
        onMounted(() => this.state.cameras.forEach((c) => this.play(c.id)));
        onWillUnmount(() => {
            Object.values(this.players).forEach((p) => p.destroy());
            Object.values(this.timers).forEach((t) => clearInterval(t));
            Object.values(this.offlineTimers).forEach((t) => clearTimeout(t));
        });
    }

    toggleQuality(id) {
        // '0' = Full HD main stream, '1' = standard definition sub stream
        this.forced[id] = this.state.quality[id] === "0" ? "1" : "0";
        this.play(id);
    }

    get single() {
        return this.state.cameras.length === 1;
    }

    playFlv(id, video, url, type = "flv") {
        const mp = window.mpegts;
        if (!mp || !mp.getFeatureList().mseLivePlayback) {
            this.state.tiles[id] = { status: "error", message: "This browser cannot play FLV. Switch the camera Protocol to HLS." };
            return;
        }
        const player = mp.createPlayer(
            { type, isLive: true, url, hasAudio: type === "mpegts" },
            {
                enableWorker: false,
                enableStashBuffer: true,
                stashInitialSize: 384,
                lazyLoad: false,
                autoCleanupSourceBuffer: true,
                autoCleanupMaxBackwardDuration: 30,
                autoCleanupMinBackwardDuration: 15,
                liveSync: false, // no seeking: seeks land between keyframes and look like buffering
            }
        );
        player.on(mp.Events.ERROR, (type, detail) => {
            // the relay needs a moment right after a camera starts: retry a few times before giving up
            if ((this.retries[id] || 0) < 3) {
                this.retries[id] = (this.retries[id] || 0) + 1;
                this.state.tiles[id] = { status: "loading" };
                setTimeout(() => this.play(id), 3000);
                return;
            }
            this.state.tiles[id] = { status: "error", message: `Playback error: ${type} ${detail || ""}` };
        });
        player.on(mp.Events.MEDIA_INFO, () => {
            this.retries[id] = 0;
            this.state.tiles[id] = { status: "playing" };
        });
        player.attachMediaElement(video);
        // MPEG-TS streams give no MEDIA_INFO event: the first decoded frame means the picture is live
        video.onloadeddata = () => {
            this.retries[id] = 0;
            this.state.tiles[id] = { status: "playing" };
        };
        player.load();
        clearTimeout(this.noVideoTimers && this.noVideoTimers[id]);
        this.noVideoTimers = this.noVideoTimers || {};
        this.noVideoTimers[id] = setTimeout(() => {
            const t = this.state.tiles[id];
            if (t && t.status !== "playing" && this.players[id] === player) {
                this.state.tiles[id] = { status: "error", message: "ONLINE BUT NOT SENDING VIDEO. Check the camera's internet connection.", offline: true };
            }
        }, 25000);
        // Play only while at least CUSHION seconds are buffered; pause to refill if it runs dry.
        const CUSHION = 0.5;
        const STALL_MS = 8000;      // no new video for this long -> restart the tile
        const edgeOf = () => (video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0);
        const ahead = () => edgeOf() - video.currentTime;
        video.pause();
        let lastEdge = -1;
        let lastChange = Date.now();
        clearInterval(this.timers[id]);
        this.timers[id] = setInterval(() => {
            if (!video.isConnected) {
                clearInterval(this.timers[id]);
                return;
            }
            const edge = edgeOf();
            if (edge !== lastEdge) {
                lastEdge = edge;
                lastChange = Date.now();
            } else if (Date.now() - lastChange > STALL_MS) {
                // the stream stopped delivering: reload it
                clearInterval(this.timers[id]);
                this.state.tiles[id] = { status: "loading" };
                this.play(id);
                return;
            }
            const a = ahead();
            if (video.paused && a >= CUSHION) {
                video.play().catch(() => {});
            } else if (!video.paused && a < 0.12) {
                video.pause(); // ran dry: wait for the cushion to refill instead of stuttering
            } else if (a > 2.5) {
                video.currentTime = edge - CUSHION; // drifted far behind
            }
        }, 250);
        // The Play button: if there is nothing buffered, the picture is stale, so reload the stream.
        video.onplay = () => {
            if (ahead() < 0.3) {
                this.state.tiles[id] = { status: "loading" };
                this.play(id);
            }
        };
        this.players[id] = player;
    }

    keepNearLive(id, video) {
        // If the picture drifts more than ~4s behind the newest buffered frame, jump forward.
        clearInterval(this.timers[id]);
        this.timers[id] = setInterval(() => {
            if (!video.isConnected) {
                clearInterval(this.timers[id]);
                return;
            }
            if (video.paused || !video.buffered.length) {
                return;
            }
            const edge = video.buffered.end(video.buffered.length - 1);
            if (edge - video.currentTime > 4) {
                video.currentTime = edge - 1;
            }
        }, 2000);
    }

    async play(id) {
        this.state.tiles[id] = { status: "loading" };
        if (this.players[id]) {
            this.players[id].destroy();
            delete this.players[id];
        }
        const res = await this.rpc("/jftech_cctv/stream", { camera_id: id, quality: this.forced[id] });
        if (res.quality) {
            this.state.quality[id] = res.quality;
        }
        if (res.error) {
            this.state.tiles[id] = { status: "error", message: res.error, offline: !!res.offline };
            if (res.offline) {
                // keep checking: the picture starts by itself as soon as the camera comes online
                clearTimeout(this.offlineTimers[id]);
                this.offlineTimers[id] = setTimeout(() => this.play(id), 10000);
            }
            return;
        }
        const video = document.getElementById(`jftech_video_${id}`);
        if (!video) {
            return;
        }
        if (res.protocol === "mpegts") {
            this.playFlv(id, video, res.url, "mpegts");
            return;
        }
        if (res.protocol && res.protocol.startsWith("flv")) {
            this.playFlv(id, video, res.url);
            return;
        }
        if (window.Hls && window.Hls.isSupported()) {
            const hls = new window.Hls({
                lowLatencyMode: true,
                liveSyncDurationCount: 2,
                liveMaxLatencyDurationCount: 4,
                maxLiveSyncPlaybackRate: 1.5,
                backBufferLength: 10,
                maxBufferLength: 6,
                maxMaxBufferLength: 10,
            });
            hls.on(window.Hls.Events.ERROR, (_e, data) => {
                if (data.fatal) {
                    this.state.tiles[id] = { status: "error", message: `Playback error: ${data.details}` };
                }
            });
            hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
                this.state.tiles[id] = { status: "playing" };
                video.play().catch(() => {});
            });
            hls.loadSource(res.url);
            hls.attachMedia(video);
            this.players[id] = hls;
            this.keepNearLive(id, video);
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
            video.src = res.url;
            video.play().catch(() => {});
            this.state.tiles[id] = { status: "playing" };
        } else {
            this.state.tiles[id] = { status: "error", message: "HLS is not supported by this browser." };
        }
    }
}

registry.category("actions").add("jftech_cctv.live_view", JftechLiveWall);
