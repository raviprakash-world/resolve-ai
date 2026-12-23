from functools import lru_cache
from typing import Literal, Self

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # A startup error must not print a rejected secret.
    model_config = SettingsConfigDict(hide_input_in_errors=True)

    internal_api_key: SecretStr = Field(min_length=32)
    # Empty turns the AI features off; the rest of the product keeps working.
    gemini_api_key: SecretStr = SecretStr("")
    gemini_chat_model: str = "gemini-3.5-flash-lite"
    # Changing it makes stored embeddings useless: every document must be indexed again.
    gemini_embedding_model: str = "gemini-embedding-2"

    # Characters. Overlap repeats the end of a chunk, so an answer on the border is not cut in two.
    chunk_size: int = Field(default=1200, ge=200, le=8000)
    chunk_overlap: int = Field(default=200, ge=0)
    log_level: Literal["error", "warn", "info", "debug"] = "info"

    @model_validator(mode="after")
    def overlap_is_smaller_than_half(self) -> Self:
        if self.chunk_overlap * 2 > self.chunk_size:
            raise ValueError("CHUNK_OVERLAP must be at most half of CHUNK_SIZE")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()  # values come from the environment
