from app.schemas.common import ApiModel


class AreaUsageOut(ApiModel):
    key: str
    label: str
    calls: int
    input_tokens: int
    # Part of input_tokens that the provider charged at its lower, cached price. None: not recorded for this area.
    cached_input_tokens: int | None
    output_tokens: int
    # None when no price is known for the model.
    estimated_cost_usd: float | None


class AppUsageOut(ApiModel):
    days: int
    areas: list[AreaUsageOut]
    total_tokens: int
    estimated_cost_usd: float | None
    note: str
