/** @odoo-module **/

import { Component, useState, useRef, onMounted, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const EXAMPLE_PROMPTS = [
    "List the total cost of ownership for all my assets.",
    "Give me a list of all service tasks performed on my assets in the last one year.",
    "Show my top 5 most expensive vehicles to maintain.",
    "List vehicles with the most downtime in the past year.",
];

const START_CREDITS = 99;

function nowLabel() {
    return new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
}

class SfReportingFormView extends Component {
    static components = {};

    static template = xml`
<div class="sf-inspection-page" id="sf_reporting_form_root">
    <div class="sf-hdr">
        <div class="sf-title-wrap">
            <span class="sf-title">Reporting</span>
            <span class="sf-badge-beta">Beta</span>
        </div>
        <div class="sf-hdr-right">
            <span class="sf-reporting-ai-powered">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.6 5.2L19 9l-5.4 1.8L12 16l-1.6-5.2L5 9l5.4-1.8z"/></svg>
                AI Powered
            </span>
        </div>
    </div>

    <div class="sf-card sf-reporting-card">
        <div class="sf-vehicle-tabs">
            <button type="button" class="sf-tab sf-tab-active">Create Report</button>
            <button type="button" class="sf-add-outline-btn sf-reporting-new-btn" t-on-click="onNewReport">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/></svg>
                New Report
            </button>
        </div>

        <div class="sf-reporting-chat" t-ref="chatScroll">
            <t t-foreach="state.messages" t-as="m" t-key="m_index">
                <div t-attf-class="sf-reporting-msg-row {{ m.role === 'user' ? 'sf-reporting-msg-row-user' : '' }}">
                    <t t-if="m.role === 'assistant'">
                        <span class="sf-reporting-avatar">
                            <i class="fi fi-rr-robot" style="color:white;font-size:14px;position:relative;top:1px;"></i>
                        </span>
                    </t>
                    <div class="sf-reporting-msg-col">
                        <div t-attf-class="sf-reporting-bubble {{ m.role === 'user' ? 'sf-reporting-bubble-user' : '' }}"><t t-esc="m.text"/></div>
                        <div class="sf-reporting-time"><t t-esc="m.time"/></div>
                    </div>
                </div>
            </t>
        </div>

        <div class="sf-reporting-examples">
            <div class="sf-reporting-examples-label">Try these examples:</div>
            <div class="sf-reporting-examples-grid">
                <t t-foreach="examplePrompts" t-as="ex" t-key="ex_index">
                    <button type="button" class="sf-reporting-example-btn" t-on-click="() => this.onExampleClick(ex)"><t t-esc="ex"/></button>
                </t>
            </div>
        </div>

        <div class="sf-reporting-input-row">
            <input class="sf-reporting-input" type="text" placeholder="Describe the report you want to generate..."
                   t-att-value="state.inputText" t-on-input="onInputChange" t-on-keydown="onInputKeydown"/>
            <button type="button" class="sf-reporting-send-btn" t-on-click="onSend" title="Send">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M2 21l21-9L2 3v7l15 2-15 2z"/></svg>
            </button>
        </div>
        <div class="sf-reporting-credits">AI credits remaining: <t t-esc="state.credits"/></div>
        <div class="sf-reporting-disclaimer">Simply Fleet's Reporting module uses AI to generate custom reports. Always verify results for accuracy.</div>
    </div>
</div>`;

    setup() {
        this.orm = useService("orm");
        this.chatScrollRef = useRef("chatScroll");
        this.state = useState({
            messages: [
                { role: "assistant", text: "Welcome to AI-powered reporting. Describe the report you need and I'll create it for you.", time: nowLabel() },
            ],
            inputText: "",
            credits: START_CREDITS,
            loading: false,
        });
        onMounted(() => this._scrollToBottom());
    }

    get examplePrompts() {
        return EXAMPLE_PROMPTS;
    }

    _scrollToBottom() {
        const el = this.chatScrollRef.el;
        if (el) el.scrollTop = el.scrollHeight;
    }

    onNewReport() {
        this.state.messages.splice(0, this.state.messages.length, {
            role: "assistant",
            text: "Welcome to AI-powered reporting. Describe the report you need and I'll create it for you.",
            time: nowLabel(),
        });
        this.state.inputText = "";
        this.state.loading = false;
    }

    onInputChange(ev) {
        this.state.inputText = ev.target.value;
    }
    onInputKeydown(ev) {
        if (ev.key === "Enter") this.onSend();
    }
    onExampleClick(text) {
        if (this.state.loading) return;
        this._sendMessage(text);
    }
    onSend() {
        if (this.state.loading) return;
        const text = this.state.inputText.trim();
        if (!text) return;
        this.state.inputText = "";
        this._sendMessage(text);
    }
    async _sendMessage(text) {
        this.state.messages.push({ role: "user", text, time: nowLabel() });
        if (this.state.credits > 0) this.state.credits -= 1;
        this.state.loading = true;
        const thinkingMsg = { role: "assistant", text: "Generating report…", time: nowLabel(), thinking: true };
        this.state.messages.push(thinkingMsg);
        requestAnimationFrame(() => this._scrollToBottom());

        let reply;
        try {
            reply = await this.orm.call("simply.fleet.reporting", "generate_report", [text]);
        } catch (e) {
            reply = "Something went wrong generating that report. Please try again.";
        }
        const idx = this.state.messages.indexOf(thinkingMsg);
        if (idx !== -1) {
            this.state.messages[idx] = { role: "assistant", text: reply, time: nowLabel() };
        }
        this.state.loading = false;
        requestAnimationFrame(() => this._scrollToBottom());
    }
}

registry.category("actions").add("sf_reporting_form", SfReportingFormView);
