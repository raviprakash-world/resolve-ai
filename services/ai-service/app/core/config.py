from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # A startup error must not print a rejected secret.
    model_config = SettingsConfigDict(hide_input_in_errors=True)

    internal_api_key: SecretStr = Field(min_length=32)
    log_level: Literal["error", "warn", "info", "debug"] = "info"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # values come from the environment
