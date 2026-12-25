"""
Nigerian ports and terminals offered in the shipment form. Last reviewed December 2026.

Port terminals: Logistics Cluster port assessment, APM Terminals, ICTSI, Maersk and MSC Nigeria pages.
Bonded terminals: only names confirmed in a published source (NPA holding-bay list,
Shippers' Council and Customs reports, shipping lines). There is no complete public
list and terminals open and close, so people can always type another name, and it is
remembered for their organisation.
"""

LAGOS_BONDED = [
    "AML Bonded Terminal", "Clarion Bonded Terminal", "Classic Bonded Terminal", "Denca Bonded Terminal",
    "Emog Bonded Terminal", "Fano Bonded Terminal", "GMT Bonded Terminal", "Hannover Bonded Terminal",
    "Jealith Bonded Terminal", "Kachicares Terminal", "Michelle Bonded Terminal", "Migfo Bonded Terminal",
    "Sapid Bonded Terminal", "Sifax Bonded Terminal, Ijora", "Sifax Bonded Terminal, Okota", "Unity Bonded Terminal",
]
EASTERN_BONDED = [
    "Blue Anchor Bonded Terminal", "C2C Bonded Terminal", "Clarion Bonded Terminal, Enugu", "Zenith Shipping Bonded Terminal",
]
AIR_HANDLERS = ["NAHCO cargo terminal", "SAHCO cargo terminal"]

# (group, name, port terminals, bonded terminals)
PORTS = [
    ("Seaports", "Apapa Port (Lagos Port Complex)", [
        "APM Terminals Apapa", "ENL Consortium (Terminals C and D)", "Apapa Bulk Terminal (Terminals A and B)",
        "Greenview Development (Terminal E)"], LAGOS_BONDED),
    ("Seaports", "Tin Can Island Port", [
        "PTML (Ports and Terminal Multiservices)", "Five Star Logistics", "TICT (Tin Can Island Container Terminal)",
        "Port and Cargo Handling Services", "Josepdam Port Services", "Kirikiri Lighter Terminal"], LAGOS_BONDED),
    ("Seaports", "Lekki Deep Sea Port", ["Lekki Freeport Terminal"], LAGOS_BONDED),
    ("Seaports", "Snake Island Port", ["Nigerdock"], LAGOS_BONDED),
    ("Seaports", "Onne Port", [
        "West Africa Container Terminal (WACT)", "Onne Multipurpose Terminal (OMT)", "Intels", "Brawal"], EASTERN_BONDED),
    ("Seaports", "Port Harcourt Port (Rivers Port)", [
        "Ports and Terminal Operators (PTOL)", "BUA Ports and Terminals"], EASTERN_BONDED),
    ("Seaports", "Warri Port (Delta Port)", [
        "Intels", "Ocean and Cargo Terminal Services", "Associated Maritime Services"], []),
    ("Seaports", "Calabar Port", ["ECM Terminals", "Intels", "Shoreline Logistics"], []),
    ("Airports", "Lagos Airport (Murtala Muhammed)", AIR_HANDLERS, []),
    ("Airports", "Abuja Airport (Nnamdi Azikiwe)", AIR_HANDLERS, []),
    ("Airports", "Kano Airport (Mallam Aminu Kano)", AIR_HANDLERS, []),
    ("Airports", "Port Harcourt Airport", AIR_HANDLERS, []),
    ("Airports", "Owerri Airport (Sam Mbakwe)", [], []),
    ("Airports", "Enugu Airport (Akanu Ibiam)", [], []),
    ("Airports", "Calabar Airport (Margaret Ekpo)", [], []),
    ("Inland dry ports", "Dala Dry Port, Kano", [], []),
    ("Inland dry ports", "Kaduna Dry Port", [], []),
    ("Inland dry ports", "Funtua Dry Port, Katsina", [], []),
]
PORT_NAMES = {name for _, name, _, _ in PORTS}
