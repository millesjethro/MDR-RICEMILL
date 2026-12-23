from datetime import date
from decimal import Decimal
import re
from uuid import UUID


PACK_KG = {"50 KLS": 50, "25 KLS": 25, "10 KLS": 10, "5 KLS": 5}


class InputError(ValueError):
    pass


def text_field(data, key, label, limit, required=True):
    value = data.get(key, "")
    if not isinstance(value, str):
        raise InputError(f"Enter text for {label}.")
    value = value.strip().replace("\r\n", "\n").replace("\r", "\n")
    if required and not value:
        raise InputError(f"Enter {label}.")
    if len(value) > limit or any(ord(char) < 32 and char not in "\n\t" for char in value):
        raise InputError(f"Keep {label} within {limit} characters and remove control characters.")
    return value


def numeric_field(data, key, label, places, *, default=None, positive=False):
    raw = data.get(key)
    if (raw is None or raw == "") and default is not None:
        return default
    raw = str(raw).strip()
    pattern = r"[0-9]{1,9}" + (rf"(?:\.[0-9]{{1,{places}}})?" if places else "")
    if not re.fullmatch(pattern, raw):
        precision = f" and up to {places} decimal places" if places else " and no decimals"
        raise InputError(f"Enter {label} with 1–9 whole-number digits{precision}.")
    value = int(Decimal(raw) * 10**places)
    if positive and value == 0:
        raise InputError(f"Enter {label} greater than zero.")
    return value


def entry_id(data):
    try:
        return str(UUID(data.get("id", "")))
    except (ValueError, AttributeError, TypeError):
        raise InputError("Invalid entry ID. Reopen the form and try again.") from None


def business_date_field(data):
    try:
        raw_date = data.get("business_date", "")
        business_date = date.fromisoformat(raw_date).isoformat()
        if raw_date != business_date:
            raise ValueError
    except (ValueError, TypeError):
        raise InputError("Enter a valid business date.") from None
    return business_date


def record_identity(data):
    return {"id": entry_id(data), "business_date": business_date_field(data)}
