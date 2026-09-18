#!/usr/bin/env python3
"""Prepare a dedicated Auto Ingest E2E account from approved local model settings."""

import argparse
import base64
from pathlib import Path

from werkzeug.security import generate_password_hash

from api.apps.services.models_api_service import MODEL_TYPE_TO_FIELD
from api.db.db_models import DB, Tenant, TenantModel, TenantModelInstance, TenantModelProvider, User
from common.misc_utils import get_uuid


def hash_login_password(raw_password: str) -> str:
    """Hash a password the same way the login route verifies it.

    The login route RSA-decrypts the client payload to `base64(raw_password)`
    (see `api/utils/crypt.py::decrypt`) and checks that against the stored
    hash, so the stored hash must cover the base64 form, not the raw string.
    """
    password_base64 = base64.b64encode(raw_password.encode("utf-8")).decode("utf-8")
    return generate_password_hash(password_base64)


def parse_model_id(model_id: str) -> tuple[str, str, str]:
    model_name, instance_name, provider_name = model_id.rsplit("@", 2)
    return model_name, instance_name, provider_name


def get_user(email: str) -> User:
    user = User.get_or_none(User.email == email, User.status == "1")
    if not user:
        raise RuntimeError(f"Active user not found: {email}")
    return user


def read_profile(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        if not separator:
            raise RuntimeError(f"Invalid profile line: {line}")
        values[key] = value
    return values


def copy_default_model(source_tenant_id: str, target_tenant_id: str, model_type: str) -> str:
    field_name = MODEL_TYPE_TO_FIELD[model_type]
    source_tenant = Tenant.get_by_id(source_tenant_id)
    model_id = getattr(source_tenant, field_name)
    if not model_id:
        raise RuntimeError(f"Source tenant has no {model_type} default model")

    model_name, instance_name, provider_name = parse_model_id(model_id)
    source_provider = TenantModelProvider.get_or_none(
        TenantModelProvider.tenant_id == source_tenant_id,
        TenantModelProvider.provider_name == provider_name,
    )
    if not source_provider:
        raise RuntimeError(f"Source provider not found: {provider_name}")
    source_instance = TenantModelInstance.get_or_none(
        TenantModelInstance.provider_id == source_provider.id,
        TenantModelInstance.instance_name == instance_name,
    )
    if not source_instance:
        raise RuntimeError(f"Source instance not found: {provider_name}/{instance_name}")

    target_provider = TenantModelProvider.get_or_none(
        TenantModelProvider.tenant_id == target_tenant_id,
        TenantModelProvider.provider_name == provider_name,
    )
    if not target_provider:
        target_provider = TenantModelProvider.create(
            id=get_uuid(), tenant_id=target_tenant_id, provider_name=provider_name
        )

    target_instance = TenantModelInstance.get_or_none(
        TenantModelInstance.provider_id == target_provider.id,
        TenantModelInstance.instance_name == instance_name,
    )
    if target_instance:
        TenantModelInstance.update(
            api_key=source_instance.api_key,
            status=source_instance.status,
            extra=source_instance.extra,
        ).where(TenantModelInstance.id == target_instance.id).execute()
    else:
        target_instance = TenantModelInstance.create(
            id=get_uuid(),
            provider_id=target_provider.id,
            instance_name=instance_name,
            api_key=source_instance.api_key,
            status=source_instance.status,
            extra=source_instance.extra,
        )

    source_model = TenantModel.get_or_none(
        TenantModel.provider_id == source_provider.id,
        TenantModel.instance_id == source_instance.id,
        TenantModel.model_name == model_name,
        TenantModel.model_type == model_type,
    )
    target_model = TenantModel.get_or_none(
        TenantModel.provider_id == target_provider.id,
        TenantModel.instance_id == target_instance.id,
        TenantModel.model_name == model_name,
        TenantModel.model_type == model_type,
    )
    if source_model and target_model:
        TenantModel.update(status=source_model.status, extra=source_model.extra).where(
            TenantModel.id == target_model.id
        ).execute()
    elif source_model:
        TenantModel.create(
            id=get_uuid(),
            provider_id=target_provider.id,
            instance_id=target_instance.id,
            model_name=model_name,
            model_type=model_type,
            status=source_model.status,
            extra=source_model.extra,
        )

    Tenant.update({field_name: model_id}).where(Tenant.id == target_tenant_id).execute()
    return f"{provider_name}/{instance_name}/{model_name}"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-email", required=True)
    parser.add_argument("--profile", type=Path, required=True)
    args = parser.parse_args()
    profile = read_profile(args.profile)
    target_email = profile.get("AUTO_INGEST_E2E_EMAIL", "")
    target_password = profile.get("AUTO_INGEST_E2E_PASSWORD", "")
    if not target_email or not target_password:
        raise RuntimeError("Profile must contain AUTO_INGEST_E2E_EMAIL and AUTO_INGEST_E2E_PASSWORD")

    with DB.atomic():
        source = get_user(args.source_email)
        target = get_user(target_email)
        User.update(password=hash_login_password(target_password)).where(User.id == target.id).execute()
        copied = {
            model_type: copy_default_model(source.id, target.id, model_type)
            for model_type in ("chat", "embedding")
        }

    print(f"Prepared Auto Ingest E2E profile: chat={copied['chat']}, embedding={copied['embedding']}")


if __name__ == "__main__":
    main()
