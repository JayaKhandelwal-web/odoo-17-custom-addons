from odoo.tests.common import TransactionCase, tagged


@tagged('post_install', '-at_install')
class TestVehicleTypeSeed(TransactionCase):

    def setUp(self):
        super().setUp()
        self.Type = self.env['simply.fleet.vehicle.type'].with_context(active_test=False)

    def _count(self, name):
        return self.Type.search_count([('name', '=ilike', name)])

    def test_adds_missing_and_idempotent(self):
        self.Type.search([('name', 'in', ['Mixer', 'Loader'])]).unlink()
        before = self.Type.search_count([])
        self.Type._sf_ensure_standard_types()
        for name in ('Motorcycle', 'Generator', 'Mover', 'Loader', 'Mixer'):
            self.assertEqual(self._count(name), 1, name)
        after = self.Type.search_count([])
        self.assertGreaterEqual(after, before)
        self.Type._sf_ensure_standard_types()
        self.assertEqual(self.Type.search_count([]), after)

    def test_existing_matched_case_space_insensitive_and_archived(self):
        self.Type.search([('name', 'in', ['Mixer', 'Mover'])]).unlink()
        mixer = self.Type.create({'name': ' mixer ', 'code': 'MX-OLD', 'active': False})
        self.Type.create({'name': 'Odd', 'code': 'mover'})  # code match
        self.Type._sf_ensure_standard_types()
        self.assertEqual(self.Type.search_count([('code', '=ilike', 'mover')]), 1)
        self.assertEqual(self._count('Mixer'), 0)  # ' mixer ' has spaces; no clone
        self.assertEqual(mixer.name, ' mixer ')

    def test_customised_sequence_is_not_reordered(self):
        existing = self.Type.search([])
        if existing:
            existing[0].sequence = 77
        seqs = {t.id: t.sequence for t in self.Type.search([])}
        self.Type._sf_ensure_standard_types()
        for t in self.Type.search([('id', 'in', list(seqs))]):
            self.assertEqual(t.sequence, seqs[t.id])

    def test_custom_type_bumped_after_standard_only_when_reordering(self):
        self.Type.search([]).write({'sequence': 10})  # pristine state
        custom = self.Type.create({'name': 'ZZ Custom', 'code': 'ZZ_CUSTOM'})
        self.Type._sf_ensure_standard_types()
        self.assertEqual(custom.sequence, 100)
        again = self.Type.create({'name': 'ZZ Custom 2', 'code': 'ZZ_CUSTOM2'})
        self.Type._sf_ensure_standard_types()  # sequences no longer all default: no reorder
        self.assertEqual(again.sequence, 10)
        self.assertEqual(custom.sequence, 100)
