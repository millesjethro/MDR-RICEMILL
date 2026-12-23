from ledger_fields import InputError, entry_id, numeric_field, record_identity, text_field


SACKS = {
    "ordinary_25": ("Ordinary", 25), "ordinary_50": ("Ordinary", 50),
    "laminated_25": ("Laminated", 25), "laminated_50": ("Laminated", 50),
}
DEFAULT_CATALOG = {
    "version": 0, "milling_rate": None,
    "sacks": [{"id": key, "name": name, "weight": weight, "rate": None}
              for key, (name, weight) in SACKS.items()],
    "deductions": [{"name": name, "rate": None} for name in ("Sorter", "Binlad", "Darak (D2)")],
}
MAX_INVOICE_CENTS = 99_999_999_999
MAX_SACK_OPTIONS = 20


def normalize_catalog(catalog):
    if isinstance(catalog["sacks"], dict):
        return {**catalog, "sacks": [
            {**option, "rate": catalog["sacks"].get(option["id"])} for option in DEFAULT_CATALOG["sacks"]
        ]}
    return catalog


def sack_id(key):
    return key if key in SACKS else entry_id({"id": key})


def invoice_catalog(catalog, invoice):
    """Keep unit prices already used on the invoice. New lines use today's catalog."""
    sacks = {line["id"]: line for line in catalog["sacks"]}
    for line in invoice["sacks"]:
        key = line.get("id") or f'{line["kind"].casefold()}_{line["weight"]}'
        sacks[key] = {"id": key, "name": line["kind"], "weight": line["weight"], "rate": line["rate"]}
    deductions = {line["name"]: line["rate"] for line in catalog["deductions"]}
    for line in invoice["deductions"]:
        deductions[line["name"]] = line["rate"]
    return {**catalog, "milling_rate": invoice["milling_rate"], "sacks": list(sacks.values()),
            "deductions": [{"name": name, "rate": rate} for name, rate in deductions.items()]}


def parse_catalog(data, version):
    def optional_rate(values, key, label):
        if values.get(key) in (None, ""):
            return None
        return numeric_field(values, key, label, 2)

    sack_input = data.get("sacks")
    lines = data.get("deductions")
    if isinstance(sack_input, dict):
        sack_input = [{**option, "rate": sack_input.get(option["id"])} for option in DEFAULT_CATALOG["sacks"]]
    if (not isinstance(sack_input, list) or len(sack_input) > MAX_SACK_OPTIONS
            or not isinstance(lines, list) or len(lines) > 20):
        raise InputError("Enter up to 20 sack options and 20 Less By rates.")
    sacks = []
    ids = set()
    sack_names = set()
    for line in sack_input:
        if not isinstance(line, dict) or not isinstance(line.get("id"), str):
            raise InputError("Enter a name, weight, and price for each sack option.")
        key = sack_id(line["id"])
        name = text_field(line, "name", "sack name", 60)
        weight = numeric_field(line, "weight", "sack weight", 0)
        if weight not in (25, 50):
            raise InputError("Choose 25 kg or 50 kg for each sack option.")
        name_and_weight = (name.casefold(), weight)
        if key in ids or name_and_weight in sack_names:
            raise InputError(f'"{name}" is already listed at {weight} kg.')
        ids.add(key)
        sack_names.add(name_and_weight)
        sacks.append({"id": key, "name": name, "weight": weight,
                      "rate": optional_rate(line, "rate", f"{name} {weight} kg sack price")})
    deductions = []
    names = set()
    for line in lines:
        if not isinstance(line, dict):
            raise InputError("Enter a name and price per kilogram for each Less By option.")
        name = text_field(line, "name", "Less By name", 60)
        if name.casefold() in names:
            raise InputError(f'Less By names must be unique. "{name}" is already listed.')
        names.add(name.casefold())
        deductions.append({"name": name, "rate": optional_rate(line, "rate", f"{name} price per kg")})
    return {"version": version,
            "milling_rate": optional_rate(data, "milling_rate", "milling fee per kg"),
            "sacks": sacks,
            "deductions": deductions}


def parse_service(data, previous=None):
    sack_input = data.get("sacks")
    deductions = data.get("deductions")
    if (not isinstance(sack_input, dict) or len(sack_input) > MAX_SACK_OPTIONS
            or not isinstance(deductions, list) or len(deductions) > 10):
        raise InputError("Enter sack quantities and up to 10 Less By items.")
    # Keep the four historical keys so an unchanged older invoice still compares equal.
    sacks = dict.fromkeys(SACKS, 0)
    for key in sack_input:
        canonical = sack_id(key)
        if canonical != key:
            raise InputError("Choose a valid rice sack option.")
        count = numeric_field(sack_input, key, "rice sack quantity", 0, default=0)
        if count:
            sacks[key] = count
    selected = {key for key, count in sacks.items() if count}
    if len(selected) > 2:
        original = {key for key, count in previous["entry"]["sacks"].items() if count} if previous else set()
        if not selected <= original:
            raise InputError("Choose up to two rice sack types.")
    lines = []
    for item in deductions:
        if not isinstance(item, dict):
            raise InputError("Choose a Less By option and enter its weight.")
        lines.append({"name": text_field(item, "name", "Less By option", 60),
                      "kilos": numeric_field(item, "kilos", "Less By kilograms", 3, positive=True)})
    reference = ({"reference_no": text_field(data, "reference_no", "reference number", 140)}
                 if "reference_no" in data else {})
    return {
        **record_identity(data),
        **reference,
        "customer": previous["entry"].get("customer", "") if reference and previous else
                    "" if reference else text_field(data, "customer", "reference number", 140),
        "comment": text_field(data, "comment", "comment", 1000, required=False),
        "bags_50": numeric_field(data, "bags_50", "50 kg bag count", 0, default=0),
        "bags_25": numeric_field(data, "bags_25", "25 kg bag count", 0, default=0),
        "loose": numeric_field(data, "loose", "loose kilograms", 3, default=0),
        "sacks": sacks,
        "deductions": lines,
    }


def make_invoice(entry, catalog):
    kilos = entry["bags_50"] * 50_000 + entry["bags_25"] * 25_000 + entry["loose"]
    if not kilos:
        raise InputError("Enter at least one bag or a loose weight to mill.")
    milling_rate = catalog["milling_rate"]
    if milling_rate is None:
        raise InputError("Set the Milling fee in SERVICES first.")
    milling_charge = (kilos * milling_rate + 500) // 1000

    sacks = []
    sack_rates = {line["id"]: line for line in catalog["sacks"]}
    for key, count in entry["sacks"].items():
        if not count:
            continue
        option = sack_rates.get(key)
        if not option or option["rate"] is None:
            raise InputError("Choose a rice sack option with a price set in SERVICES.")
        kind, weight, rate = option["name"], option["weight"], option["rate"]
        line = {"kind": kind, "weight": weight, "count": count, "rate": rate, "amount": count * rate}
        if SACKS.get(key) != (kind, weight):
            line["id"] = key
        sacks.append(line)

    rates = {line["name"]: line["rate"] for line in catalog["deductions"]}
    deductions = []
    for item in entry["deductions"]:
        rate = rates.get(item["name"])
        if rate is None:
            raise InputError(f'Confirm the price per kg for "{item["name"]}" in SERVICES.')
        deductions.append({**item, "rate": rate, "amount": (item["kilos"] * rate + 500) // 1000})

    sack_total = sum(line["amount"] for line in sacks)
    less_total = sum(line["amount"] for line in deductions)
    gross = milling_charge + sack_total
    if max(gross, less_total) > MAX_INVOICE_CENTS:
        raise InputError("Reduce the quantities or rates. The invoice is too large.")
    if gross < less_total:
        raise InputError("Less By exceeds the milling and sack charges.")
    return {"entry": entry, "kilos": kilos, "milling_rate": milling_rate, "milling_charge": milling_charge,
            "sacks": sacks, "sack_total": sack_total, "deductions": deductions, "less_total": less_total,
            "total": gross - less_total}
