/** @odoo-module **/

import { registry } from "@web/core/registry";
import { Component, onMounted, onWillUnmount, useRef, useEffect } from "@odoo/owl";
import { standardFieldProps } from "@web/views/fields/standard_field_props";

export class TripMapWidget extends Component {
    static template = "transport_tracking.MapWidget";
    static props = {
        ...standardFieldProps,
    };

    setup() {
        this.mapContainer = useRef("mapContainer");
        this.mapElement = useRef("mapElement");
        this.map = null;
        this.marker = null;
        this.polyline = null;

        onMounted(() => {
            this.initMap();
        });

        onWillUnmount(() => {
            if (this.map) {
                this.map.remove();
            }
        });

        // Re-render when coordinates change
        useEffect(() => {
            this.updateMap();
        }, () => [this.props.record.data.current_lat, this.props.record.data.current_lng]);
    }

    initMap() {
        if (!this.mapElement.el) return;

        const lat = this.props.record.data.current_lat || 0;
        const lng = this.props.record.data.current_lng || 0;

        this.map = L.map(this.mapElement.el).setView([lat, lng], 13);

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors'
        }).addTo(this.map);

        this.marker = L.marker([lat, lng], {
            icon: L.icon({
                iconUrl: '/transport_tracking/static/description/icon.png', // Fallback to module icon or default
                iconSize: [32, 32],
                iconAnchor: [16, 32],
            })
        }).addTo(this.map);
        
        this.updateMap();
    }

    updateMap() {
        if (!this.map) return;

        const lat = this.props.record.data.current_lat || 0;
        const lng = this.props.record.data.current_lng || 0;

        if (lat !== 0 || lng !== 0) {
            const newPos = [lat, lng];
            this.marker.setLatLng(newPos);
            this.map.panTo(newPos);
            
            // In a real scenario, we'd also draw the route from the stops
            // For now, we just update the marker
        }
    }

    async onSimulateClick() {
        await this.props.record.model.root.action_simulate_movement();
        await this.props.record.model.root.load();
    }
}

registry.category("fields").add("trip_map", {
    component: TripMapWidget,
});
