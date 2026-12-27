CREATE TABLE products (
 id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 category INTEGER NOT NULL, label TEXT NOT NULL, description TEXT NOT NULL,
 pack INTEGER NOT NULL CHECK(pack IN(0,1)), published INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE variants (
 id INTEGER PRIMARY KEY, product INTEGER NOT NULL REFERENCES products, code TEXT NOT NULL,
 label TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents>=0),
 grams INTEGER NOT NULL CHECK(grams>=0), UNIQUE(product,code)
) STRICT;
CREATE TABLE components (
 pack INTEGER NOT NULL REFERENCES variants, part INTEGER NOT NULL REFERENCES variants,
 qty INTEGER NOT NULL CHECK(qty>0), PRIMARY KEY(pack,part), CHECK(pack<>part)
) STRICT;
CREATE TABLE units (
 id INTEGER PRIMARY KEY, variant INTEGER NOT NULL REFERENCES variants,
 identifier TEXT NOT NULL COLLATE NOCASE UNIQUE,
 kind TEXT NOT NULL CHECK(kind IN ('internal','serial')),
 blocked INTEGER NOT NULL DEFAULT 0 CHECK(blocked IN (0,1))
) STRICT;
CREATE INDEX by_variant ON units(variant,blocked);
CREATE TABLE promotions(code TEXT PRIMARY KEY, rules TEXT NOT NULL CHECK(json_valid(rules))) STRICT;
CREATE TABLE orders (
 id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE, owner TEXT NOT NULL,
 request TEXT NOT NULL, fingerprint TEXT NOT NULL, created INTEGER NOT NULL,
 expires INTEGER, version INTEGER NOT NULL DEFAULT 1, stage INTEGER NOT NULL DEFAULT 0 CHECK(stage BETWEEN 0 AND 3),
 cancelled INTEGER NOT NULL DEFAULT 0 CHECK(cancelled IN (0,1,2)),
 pickup INTEGER NOT NULL CHECK(pickup IN (0,1)), contact TEXT NOT NULL CHECK(json_valid(contact)),
 dates TEXT NOT NULL, parcels TEXT NOT NULL, method TEXT NOT NULL CHECK(method IN ('cash','transfer','bitcoin','card')),
 payment TEXT NOT NULL CHECK(payment IN ('due','failed','paid','refunded')),
 promo TEXT REFERENCES promotions, discount INTEGER NOT NULL CHECK(discount>=0),
 subtotal INTEGER NOT NULL CHECK(subtotal>=0), fee INTEGER NOT NULL CHECK(fee>=0),
 saving INTEGER NOT NULL CHECK(saving>=0), total INTEGER NOT NULL CHECK(total=subtotal-discount-saving+fee AND total>=0),
 UNIQUE(owner,request), CHECK(method!='cash' OR pickup=1)
) STRICT;
CREATE INDEX deadlines ON orders(expires) WHERE expires IS NOT NULL;
CREATE TABLE lines(
 id INTEGER PRIMARY KEY, sale INTEGER NOT NULL REFERENCES orders, variant INTEGER NOT NULL REFERENCES variants,
 name TEXT NOT NULL, label TEXT NOT NULL, unit INTEGER NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0),
 addon INTEGER NOT NULL CHECK(addon>=0)
) STRICT;
CREATE INDEX by_sale ON lines(sale);
CREATE TABLE allocations(
 line INTEGER NOT NULL REFERENCES lines, unit INTEGER NOT NULL REFERENCES units, released INTEGER,
 PRIMARY KEY(line,unit)
) STRICT;
CREATE UNIQUE INDEX active_unit ON allocations(unit) WHERE released IS NULL;
CREATE VIEW available AS SELECT * FROM units u WHERE blocked=0 AND NOT EXISTS
 (SELECT 1 FROM allocations a WHERE a.unit=u.id AND a.released IS NULL);
CREATE TABLE attempts(id INTEGER PRIMARY KEY,sale INTEGER NOT NULL REFERENCES orders, method TEXT NOT NULL,
 amount INTEGER NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL) STRICT;
CREATE TABLE claims(id INTEGER PRIMARY KEY,line INTEGER NOT NULL REFERENCES lines,kind TEXT NOT NULL,
 reason TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'Demande enregistrée') STRICT;
CREATE INDEX idx_claims_line ON claims(line);
CREATE TABLE events(id INTEGER PRIMARY KEY, created INTEGER NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL) STRICT;
CREATE TABLE accounts(name TEXT PRIMARY KEY,salt TEXT NOT NULL,verifier TEXT NOT NULL) STRICT;
CREATE TABLE sessions(digest TEXT PRIMARY KEY,actor TEXT NOT NULL,expires INTEGER NOT NULL) STRICT;
CREATE TABLE tickets(digest TEXT PRIMARY KEY,sale INTEGER NOT NULL UNIQUE REFERENCES orders,expires INTEGER NOT NULL) STRICT;
CREATE TABLE mail(id INTEGER PRIMARY KEY,sale INTEGER NOT NULL REFERENCES orders,kind TEXT NOT NULL,created INTEGER NOT NULL,
 recipient TEXT NOT NULL,subject TEXT NOT NULL,body TEXT NOT NULL) STRICT;
CREATE INDEX idx_mail_sale ON mail(sale);
CREATE INDEX idx_events_action_id ON events(action,id DESC);
CREATE INDEX idx_lines_variant ON lines(variant);
PRAGMA user_version=1;
