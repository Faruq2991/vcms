"""Calendar days are Nigerian days, wherever the server is. Nigeria is always one hour ahead of UTC."""
from datetime import date, datetime, timedelta, timezone

NIGERIA = timezone(timedelta(hours=1))


def nigerian_day(moment: datetime) -> date:
    return moment.astimezone(NIGERIA).date()


def today() -> date:
    return nigerian_day(datetime.now(timezone.utc))
