/** @odoo-module **/

import { registry } from "@web/core/registry";
import { listView } from "@web/views/list/list_view";
import { ListController } from "@web/views/list/list_controller";
import { useService } from "@web/core/utils/hooks";

class TransportLogbookListController extends ListController {
    setup() {
        super.setup();
        this.actionService = useService("action");
    }

    /**
     * Override "New" to open the month+vehicle wizard instead of creating
     * a blank record directly.
     */
    async createRecord({ group } = {}) {
        await this.actionService.doAction({
            type: "ir.actions.act_window",
            res_model: "transport.logbook.sheet.wizard",
            view_mode: "form",
            views: [[false, "form"]],
            target: "new",
            context: this.props.context || {},
        });
    }
}

const transportLogbookListView = {
    ...listView,
    Controller: TransportLogbookListController,
};

registry.category("views").add("transport_logbook_list", transportLogbookListView);
