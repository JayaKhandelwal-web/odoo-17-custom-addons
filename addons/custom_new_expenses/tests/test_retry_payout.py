from unittest.mock import MagicMock, patch

from odoo.exceptions import UserError
from odoo.tests.common import TransactionCase, tagged

MODEL = 'odoo.addons.custom_new_expenses.models.custom_new_expense.requests'


def _resp(status=200, data=None):
    r = MagicMock()
    r.status_code = status
    r.json.return_value = data or {}
    r.text = str(data or {})
    return r


@tagged('post_install', '-at_install')
class TestRetryPayout(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        env = cls.env
        env['ir.config_parameter'].sudo().set_param('cashfree_payout.client_id', 'test-id')
        env['ir.config_parameter'].sudo().set_param('cashfree_payout.client_secret', 'test-secret')
        env['ir.config_parameter'].sudo().set_param('cashfree_payout.environment', 'sandbox')
        bank = env['res.bank'].create({'name': 'Test Bank', 'bic': 'HDFC0000001'})
        cls.employee = env['hr.employee'].create({'name': 'Retry Tester'})
        partner = cls.employee.work_contact_id or env['res.partner'].create({'name': 'Retry Tester'})
        acc = env['res.partner.bank'].create({
            'partner_id': partner.id, 'acc_number': '1234567890', 'bank_id': bank.id,
            'cashfree_beneficiary_id': 'OLD_PAYEE',
        })
        cls.employee.bank_account_id = acc
        cls.acc = acc
        product = env['product.product'].create({'name': 'Test Cat', 'can_be_expensed': True})
        cls.expense = env['custom.new.expense'].create({
            'name': 'Retry test', 'category_id': product.id, 'employee_id': cls.employee.id,
            'expense_line_ids': [(0, 0, {
                'name': 'x', 'subtotal': 100.0, 'category_id': product.id,
                'receipt': 'aGk=', 'receipt_name': 'r.txt',
            })],
        })
        cls.expense.state = 'failed'

    def test_retry_registers_new_payee_and_pays(self):
        with patch(MODEL) as req, patch.object(type(self.expense), '_schedule_check_status_and_send_receipt'):
            req.delete.return_value = _resp(200)
            req.post.side_effect = [_resp(201, {}), _resp(200, {'transfer_id': 'cf-1'})]
            self.expense.action_retry_payout()
        self.assertEqual(self.expense.state, 'paid')
        self.assertTrue(self.expense.transfer_id.startswith('CEXP-'))
        new_id = self.acc.cashfree_beneficiary_id
        self.assertTrue(new_id.startswith('EMP_') and new_id != 'OLD_PAYEE')
        self.assertTrue(req.delete.called)
        transfer_payload = req.post.call_args_list[1].kwargs['json']
        self.assertEqual(transfer_payload['beneficiary_details']['beneficiary_id'], new_id)
        self.assertEqual(transfer_payload['transfer_amount'], 100.0)

    def test_failed_registration_keeps_state_and_clears_payee(self):
        self.expense.state = 'failed'
        with patch(MODEL) as req:
            req.delete.return_value = _resp(200)
            req.post.return_value = _resp(409, {'message': 'already exists'})
            result = self.expense.action_retry_payout()
        self.assertEqual(result['tag'], 'display_notification')
        self.assertEqual(self.expense.state, 'failed')
        self.assertFalse(self.acc.cashfree_beneficiary_id)

    def test_only_failed_can_retry(self):
        self.expense.state = 'approved'
        with self.assertRaises(UserError):
            self.expense.action_retry_payout()
