/** @odoo-module **/

import { registry } from "@web/core/registry";
import { listView } from "@web/views/list/list_view";
import { ListController } from "@web/views/list/list_controller";
import { LogbookCalendarDialog } from "./logbook_calendar_dialog";
import { useService } from "@web/core/utils/hooks";

class TransportLogbookListController extends ListController {
    setup() {
        super.setup();
        this.dialogService = useService("dialog");
    }

    async createRecord({ group } = {}) {
        this.dialogService.add(LogbookCalendarDialog, {
            context: { ...this.props.context },
            onEntrySaved: async () => {
                await this.model.load();
                this.render(true);
            },
        });
    }
}

const transportLogbookListView = {
    ...listView,
    Controller: TransportLogbookListController,
};

registry.category("views").add("transport_logbook_list", transportLogbookListView);
