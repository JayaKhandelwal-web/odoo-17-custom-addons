/** @odoo-module **/
// Read-only "Vehicle Details" modal (Vehicles list -> click vehicle name).
// Reuses the .sf-fu-vmodal* / .sf-log-detail-* classes from sf_inspection_shared.css.
// Usage: <SfVehicleDetailsModal vehicle="row" onClose="() => ..."/>
import { Component, useExternalListener, xml } from "@odoo/owl";

export class SfVehicleDetailsModal extends Component {
    static props = {
        vehicle: { type: Object },
        onClose: { type: Function },
    };
    static template = xml`
        <div class="sf-vdm-overlay" t-on-click="onClose">
            <div class="sf-vdm-modal" t-on-click.stop="() => {}">
                <div class="sf-vdm-hdr">
                    <span class="sf-vdm-title">Vehicle Details</span>
                    <span class="sf-vdm-x" t-on-click="onClose">&#215;</span>
                </div>
                <div class="sf-vdm-veh">
                    <span class="sf-vdm-avatar">
                        <img src="/simply_fleet/static/src/img/vehicle_icon.png" alt="vehicle" />
                    </span>
                    <span class="sf-vdm-name"><t t-esc="props.vehicle.name"/></span>
                    <span class="sf-vdm-pill"
                          t-att-style="pillStyle"><t t-esc="statusLabel"/></span>
                </div>
                <div class="sf-vdm-grid">
                    <t t-foreach="cells" t-as="c" t-key="c.label">
                        <div class="sf-vdm-cell">
                            <div class="sf-vdm-label"><t t-esc="c.label"/></div>
                            <div class="sf-vdm-value"><t t-esc="c.value || '-'"/></div>
                        </div>
                    </t>
                </div>
            </div>
        </div>`;

    setup() {
        useExternalListener(window, "keydown", (ev) => {
            if (ev.key === "Escape") {
                this.props.onClose();
            }
        });
    }

    onClose() {
        this.props.onClose();
    }

    get isInactive() {
        const v = this.props.vehicle;
        return String(v.status || "").toLowerCase() === "inactive" || v.active === false || v.state === "inactive";
    }

    get statusLabel() {
        return this.isInactive ? "Inactive" : "Active";
    }

    // Inline so the pill is styled regardless of which page root hosts the modal.
    get pillStyle() {
        const bg = this.isInactive ? "#d3d3d3" : "#b6d7a8";
        return `display:inline-flex;align-items:center;height:24px;padding:0 6px;border-radius:12px;font-size:12px;font-weight:400;color:#000;background:${bg};`;
    }

    get cells() {
        const v = this.props.vehicle;
        const mm = [v.brand, v.model].filter(Boolean).join(" ");
        const type = v.type_name && v.type_name !== "-" ? v.type_name : "";
        return [
            { label: "Type", value: type },
            { label: "License", value: v.license_number },
            { label: "Make & Model", value: mm },
            { label: "Year", value: v.year ? String(v.year) : "" },
            { label: "VIN / Serial #", value: v.chassis_number },
        ];
    }
}
