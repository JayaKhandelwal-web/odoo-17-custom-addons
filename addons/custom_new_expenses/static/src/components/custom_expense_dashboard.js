/** @odoo-module */

import { useService } from '@web/core/utils/hooks';
import { formatMonetary } from "@web/views/fields/formatters";
import { Component, onWillStart, useState } from "@odoo/owl";
import { registry } from '@web/core/registry';
import { listView } from "@web/views/list/list_view";
import { ListRenderer } from "@web/views/list/list_renderer";
import { kanbanView } from "@web/views/kanban/kanban_view";
import { KanbanRenderer } from "@web/views/kanban/kanban_renderer";

export class CustomExpenseDashboard extends Component {
    setup() {
        super.setup();
        this.orm = useService('orm');
        this.state = useState({
            expenses: {},
            is_manager: false,
            available_balance: 0.0,
            currency_id: null
        });

        onWillStart(async () => {
            const result = await this.orm.call("custom.new.expense", 'get_expense_dashboard', []);
            if (result && result.expense_state) {
                this.state.expenses = result.expense_state;
                this.state.is_manager = result.is_manager || false;
                this.state.available_balance = result.available_balance || 0.0;
                this.state.currency_id = result.currency || null;
            } else {
                this.state.expenses = result || {};
                this.state.is_manager = false;
                this.state.available_balance = 0.0;
                this.state.currency_id = null;
            }
        });
    }

    renderMonetaryField(value, currency_id) {
        return formatMonetary(value, { currencyId: currency_id });
    }
}
CustomExpenseDashboard.template = 'custom_new_expenses.ExpenseDashboard';

export class CustomDashboardListRenderer extends ListRenderer {}
CustomDashboardListRenderer.components = { ...ListRenderer.components, CustomExpenseDashboard };
CustomDashboardListRenderer.template = 'custom_new_expenses.DashboardListRenderer';

export class CustomDashboardKanbanRenderer extends KanbanRenderer {}
CustomDashboardKanbanRenderer.components = { ...KanbanRenderer.components, CustomExpenseDashboard };
CustomDashboardKanbanRenderer.template = 'custom_new_expenses.DashboardKanbanRenderer';

registry.category('views').add('custom_expense_dashboard_tree', {
    ...listView,
    Renderer: CustomDashboardListRenderer,
});

registry.category('views').add('custom_expense_dashboard_kanban', {
    ...kanbanView,
    Renderer: CustomDashboardKanbanRenderer,
});
