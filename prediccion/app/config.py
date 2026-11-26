from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    db_url: str = "postgresql://postgres@localhost:5432/triguero_db"
    modelos_dir: str = "modelos"
    # Seccion 3.8.3: con menos de 26 semanas no se genera proyeccion.
    min_semanas: int = 26


settings = Settings()
