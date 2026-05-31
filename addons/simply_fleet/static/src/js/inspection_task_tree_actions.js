/**
 * Simply Fleet - Inspection Task Tree View Actions
 * Adds Edit and Delete buttons to each row
 */

odoo.define('simply_fleet.inspection_task_tree_actions', function(require) {
    'use strict';

    const TreeView = require('web.TreeView');
    const rpc = require('web.rpc');

    // Extend the TreeView widget
    TreeView.include({
        _render: function() {
            const self = this;
            const result = this._super.apply(this, arguments);

            // After rendering, add action buttons if this is the inspection task tree
            if (this.model === 'simply.fleet.inspection.task') {
                this._addInspectionTaskActions();
            }

            return result;
        },

        _addInspectionTaskActions: function() {
            const self = this;
            try {
                // Find the tree table
                const table = this.$el.find('table.o_sf_inspection_tasks_tree');
                if (!table.length) return;

                // Add buttons to each row
                table.find('tbody tr').each(function() {
                    const row = $(this);
                    const recordId = row.data('id');

                    if (!recordId || row.find('.o_sf_action_buttons').length > 0) return;

                    const taskName = row.find('td:first').text().trim() || 'this task';

                    // Create action buttons
                    const actionDiv = $('<div>', {
                        class: 'o_sf_action_buttons',
                        html: `
                            <button class="btn btn-sm btn-link o_sf_edit_btn" title="Edit" data-id="${recordId}">
                                <i class="fa fa-pencil"></i>
                            </button>
                            <button class="btn btn-sm btn-link o_sf_delete_btn" title="Delete" data-id="${recordId}">
                                <i class="fa fa-trash"></i>
                            </button>
                        `
                    });

                    // Attach event handlers
                    actionDiv.find('.o_sf_edit_btn').on('click', function(e) {
                        e.preventDefault();
                        e.stopPropagation();
                        self._openEditForm(recordId);
                    });

                    actionDiv.find('.o_sf_delete_btn').on('click', function(e) {
                        e.preventDefault();
                        e.stopPropagation();
                        self._deleteRecord(recordId, taskName);
                    });

                    // Append to the last cell of the row
                    const lastCell = row.find('td:last');
                    if (lastCell.length) {
                        actionDiv.appendTo(lastCell);
                    } else {
                        // If no cells, append as new cell
                        const newCell = $('<td>');
                        actionDiv.appendTo(newCell);
                        row.append(newCell);
                    }
                });
            } catch (err) {
                console.error('Error adding inspection task actions:', err);
            }
        },

        _openEditForm: function(recordId) {
            this.do_action({
                type: 'ir.actions.act_window',
                res_model: 'simply.fleet.inspection.task',
                res_id: parseInt(recordId),
                views: [[false, 'form']],
                target: 'current',
            }, {
                on_close: () => this.reload()
            });
        },

        _deleteRecord: function(recordId, taskName) {
            const self = this;
            if (!confirm(`Are you sure you want to delete "${taskName}"?`)) return;

            rpc.query({
                model: 'simply.fleet.inspection.task',
                method: 'unlink',
                args: [[parseInt(recordId)]],
            }).then(() => {
                self.reload();
            }).catch((err) => {
                alert('Delete failed: ' + (err.data?.message || err.message || 'Try again'));
            });
        }
    });

    return {};
});
