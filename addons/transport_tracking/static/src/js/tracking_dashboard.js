/** @odoo-module **/

import { registry } from "@web/core/registry";
import { Component, onWillStart, onMounted, onWillUnmount, useRef, useState } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

export class TrackingDashboard extends Component {
    static template = "transport_tracking.TrackingDashboard";

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.mapElement = useRef("mapElement");
        this.state = useState({
            activeTrips: [],
            activeTripsCount: 0,
        });
        this.map = null;
        this.markers = {};

        onWillStart(async () => {
            await this.loadData();
        });

        onMounted(() => {
            this.initMap();
            // Auto refresh every 30 seconds
            this.refreshInterval = setInterval(() => this.refreshData(), 30000);
        });

        onWillUnmount(() => {
            if (this.map) {
                this.map.remove();
            }
            clearInterval(this.refreshInterval);
        });
    }

    async loadData() {
        const trips = await this.orm.searchRead(
            "transport.trip",
            [["state", "=", "started"]],
            ["name", "vehicle_id", "current_lat", "current_lng", "progress"]
        );
        this.state.activeTrips = trips.map(t => ({
            id: t.id,
            name: t.name,
            vehicle_name: t.vehicle_id[1],
            lat: t.current_lat,
            lng: t.current_lng,
            progress: t.progress,
        }));
        this.state.activeTripsCount = trips.length;
    }

    initMap() {
        if (!this.mapElement.el) return;

        this.map = L.map(this.mapElement.el).setView([20.5937, 78.9629], 5); // Center of India

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors'
        }).addTo(this.map);

        this.updateMarkers();
    }

    updateMarkers() {
        if (!this.map) return;

        // Clear existing markers not in current data
        const currentIds = this.state.activeTrips.map(t => t.id);
        Object.keys(this.markers).forEach(id => {
            if (!currentIds.includes(parseInt(id))) {
                this.map.removeLayer(this.markers[id]);
                delete this.markers[id];
            }
        });

        // Add or update markers
        this.state.activeTrips.forEach(trip => {
            if (trip.lat && trip.lng) {
                if (this.markers[trip.id]) {
                    this.markers[trip.id].setLatLng([trip.lat, trip.lng]);
                } else {
                    const marker = L.marker([trip.lat, trip.lng], {
                        title: trip.name,
                        icon: L.icon({
                            iconUrl: '/transport_tracking/static/description/icon.png',
                            iconSize: [32, 32],
                            iconAnchor: [16, 32],
                        })
                    }).addTo(this.map);
                    
                    marker.bindPopup(`
                        <div class="p-1">
                            <h6 class="mb-1">${trip.name}</h6>
                            <div class="small"><b>Vehicle:</b> ${trip.vehicle_name}</div>
                            <div class="small"><b>Progress:</b> ${trip.progress}%</div>
                            <button class="btn btn-primary btn-sm mt-2 w-100 o_view_trip" data-trip-id="${trip.id}">View Details</button>
                        </div>
                    `);
                    
                    this.markers[trip.id] = marker;
                }
            }
        });

        // Fit bounds if we have markers
        if (Object.keys(this.markers).length > 0) {
            const group = new L.featureGroup(Object.values(this.markers));
            this.map.fitBounds(group.getBounds().pad(0.1));
        }
    }

    async refreshData() {
        await this.loadData();
        this.updateMarkers();
    }

    focusTrip(trip) {
        if (this.markers[trip.id]) {
            this.map.setView(this.markers[trip.id].getLatLng(), 15);
            this.markers[trip.id].openPopup();
        }
    }

    handlePopupClick(ev) {
        if (ev.target.classList.contains("o_view_trip")) {
            const tripId = parseInt(ev.target.dataset.tripId);
            this.action.doAction({
                type: "ir.actions.act_window",
                res_model: "transport.trip",
                res_id: tripId,
                views: [[false, "form"]],
                target: "current",
            });
        }
    }
}

registry.category("actions").add("transport_tracking.dashboard", TrackingDashboard);
