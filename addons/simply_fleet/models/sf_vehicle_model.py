from odoo import api, fields, models

# Common Indian-market models per Make. Only seeds the list; Admin can add more.
_SF_STANDARD_MODELS = {
    'Tata Motors': ['Nexon', 'Punch', 'Harrier', 'Safari', 'Tiago', 'Tigor', 'Altroz', 'Curvv', 'Ace', 'Intra', 'Yodha', 'Winger', 'Starbus', 'Magic', 'LPT 1613', 'Prima', 'Signa', 'Ultra'],
    'Maruti Suzuki': ['Alto', 'Swift', 'Baleno', 'Dzire', 'WagonR', 'Ertiga', 'Brezza', 'Eeco', 'Super Carry', 'Fronx', 'Grand Vitara', 'Celerio', 'Ignis', 'XL6', 'Invicto'],
    'Mahindra': ['Scorpio', 'Scorpio-N', 'Bolero', 'Bolero Pik-Up', 'Thar', 'XUV700', 'XUV300', 'Marazzo', 'Supro', 'Jeeto', 'Furio', 'Blazo', 'Tourister'],
    'Hyundai': ['i10', 'i20', 'Creta', 'Venue', 'Verna', 'Aura', 'Exter', 'Alcazar', 'Tucson'],
    'Toyota': ['Innova Crysta', 'Innova Hycross', 'Fortuner', 'Etios', 'Glanza', 'Urban Cruiser Hyryder', 'Hilux', 'Camry', 'Hiace'],
    'Honda': ['City', 'Amaze', 'Elevate', 'Jazz', 'WR-V', 'Activa', 'Shine', 'Unicorn', 'CB350'],
    'Kia': ['Seltos', 'Sonet', 'Carens', 'Carnival'],
    'MG': ['Hector', 'Astor', 'ZS EV', 'Gloster', 'Comet EV'],
    'Renault': ['Kwid', 'Triber', 'Kiger', 'Duster'],
    'Nissan': ['Magnite', 'Micra', 'Sunny'],
    'Skoda': ['Kushaq', 'Slavia', 'Octavia', 'Superb', 'Kodiaq'],
    'Volkswagen': ['Virtus', 'Taigun', 'Polo', 'Vento', 'Tiguan'],
    'Ford': ['EcoSport', 'Figo', 'Endeavour', 'Aspire', 'Freestyle'],
    'Chevrolet': ['Beat', 'Spark', 'Sail', 'Tavera', 'Cruze'],
    'Datsun': ['Go', 'Go+', 'Redi-GO'],
    'Jeep': ['Compass', 'Meridian', 'Wrangler'],
    'Citroën': ['C3', 'C5 Aircross', 'eC3'],
    'BMW': ['3 Series', '5 Series', 'X1', 'X5', '7 Series'],
    'Mercedes-Benz': ['C-Class', 'E-Class', 'GLA', 'GLC', 'Sprinter', 'V-Class'],
    'Audi': ['A4', 'A6', 'Q3', 'Q5', 'Q7'],
    'Volvo': ['XC40', 'XC60', 'XC90', '9400', 'B8R', 'FH', 'FM'],
    'Ashok Leyland': ['Dost', 'Bada Dost', 'Partner', 'Boss', 'Ecomet', 'Captain', 'Viking', 'Lynx', 'Oyster', 'Sunshine'],
    'Eicher': ['Pro 2049', 'Pro 3015', 'Pro 6031', 'Pro 8031', 'Skyline', 'Starline', 'Polaris'],
    'BharatBenz': ['1015R', '1215R', '1617R', '2823C', '3523R', '4228R', '5528TT'],
    'Force Motors': ['Traveller', 'Tempo Traveller', 'Trax', 'Gurkha', 'Urbania', 'Citiline'],
    'Isuzu': ['D-Max V-Cross', 'D-Max Regular Cab', 'MU-X', 'S-Cab'],
    'SML Isuzu': ['Sartaj', 'Samrat', 'Prestige', 'Executive'],
    'Scania': ['P360', 'G410', 'Metrolink', 'Touring'],
    'MAN': ['CLA', 'TGS'],
    'Piaggio': ['Ape City', 'Ape Xtra', 'Porter', 'Vespa'],
    'Atul Auto': ['Gem', 'Shakti', 'Smart'],
    'Olectra': ['K9', 'K7', 'eBuzz'],
    'JBM': ['Eco-Life', 'Eco-Life 9m'],
    'Switch Mobility': ['EiV12', 'EiV22'],
    'Hero': ['Splendor Plus', 'HF Deluxe', 'Passion Pro', 'Glamour', 'Xtreme 160R', 'Destini'],
    'Bajaj': ['Pulsar', 'Platina', 'CT 100', 'Avenger', 'Dominar', 'Chetak'],
    'TVS': ['Apache', 'Jupiter', 'Raider', 'Star City', 'XL100', 'iQube'],
    'Royal Enfield': ['Classic 350', 'Bullet 350', 'Meteor 350', 'Hunter 350', 'Himalayan', 'Interceptor 650'],
    'Yamaha': ['FZ', 'R15', 'MT-15', 'Fascino', 'Ray ZR'],
    'Suzuki': ['Access 125', 'Gixxer', 'Burgman'],
    'KTM': ['Duke 200', 'Duke 390', 'RC 200', 'Adventure 390'],
    'JCB': ['3DX', '4DX', 'NXT 215', 'JS205'],
    'Caterpillar': ['320', '330', '950', '420'],
    'Tata Hitachi': ['EX200', 'EX110', 'ZAXIS 215'],
    'Komatsu': ['PC200', 'PC130', 'WA320'],
    'Escorts Kubota': ['Farmtrac', 'Powertrac', 'Kubota NeoStar'],
    'Cummins': ['C30 D5', 'C62 D5', 'C125 D5', 'C250 D5'],
    'Kirloskar': ['KG1-62.5AS', 'KG1-125AS', 'KG1-250WS'],
    'Mahindra Powerol': ['25 kVA', '62.5 kVA', '125 kVA'],
    'Schwing Stetter': ['AM 9 C', 'AM 10 C'],
    'Ajax Fiori': ['AJAX 3000', 'AJAX 4500'],
    'Putzmeister': ['M 36-4', 'BSA 1407'],
}


class SimplyFleetVehicleModel(models.Model):
    _name = 'simply.fleet.vehicle.model'
    _description = 'Vehicle Model (master list)'
    _order = 'brand, name'

    name = fields.Char(string='Model', required=True)
    brand = fields.Char(string='Make')
    active = fields.Boolean(default=True)

    _sql_constraints = [
        ('brand_name_uniq', 'unique (brand, name)', 'This model already exists for the Make.'),
    ]

    @api.model
    def _sf_ensure_standard_models(self):
        """Seed the master list: standard models plus any model text already
        typed on existing vehicles. Idempotent."""
        existing = {(r.brand or '', r.name) for r in self.sudo().with_context(active_test=False).search([])}
        vals = []
        for brand, names in _SF_STANDARD_MODELS.items():
            for name in names:
                if (brand, name) not in existing:
                    vals.append({'brand': brand, 'name': name})
                    existing.add((brand, name))
        for v in self.env['simply.fleet.vehicle'].sudo().with_context(active_test=False).search([('model', '!=', False)]):
            key = (v.brand or '', v.model.strip())
            if v.model.strip() and key not in existing:
                vals.append({'brand': v.brand or False, 'name': v.model.strip()})
                existing.add(key)
        if vals:
            self.sudo().create(vals)
        return True
