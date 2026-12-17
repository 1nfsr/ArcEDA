"""S3 / MinIO compatible StoragePort implementation for multi-node & Kubernetes deployments."""

from __future__ import annotations

from typing import Any


class S3Storage:
    """Object storage adapter implementing StoragePort for AWS S3 and self-hosted MinIO."""

    def __init__(
        self,
        bucket: str,
        endpoint_url: str | None = None,
        access_key: str | None = None,
        secret_key: str | None = None,
        region_name: str = "us-east-1",
        client: Any | None = None,
    ) -> None:
        self._bucket = bucket
        if client is not None:
            self._client = client
        else:
            import boto3

            self._client = boto3.client(
                "s3",
                endpoint_url=endpoint_url or None,
                aws_access_key_id=access_key or None,
                aws_secret_access_key=secret_key or None,
                region_name=region_name,
            )

    def _clean_key(self, key: str) -> str:
        clean = key.lstrip("/")
        if ".." in clean.split("/"):
            raise ValueError(f"Invalid S3 object key: {key}")
        return clean

    def put_bytes(self, key: str, data: bytes) -> str:
        clean = self._clean_key(key)
        self._client.put_object(Bucket=self._bucket, Key=clean, Body=data)
        return clean

    def get_bytes(self, key: str) -> bytes:
        clean = self._clean_key(key)
        resp = self._client.get_object(Bucket=self._bucket, Key=clean)
        body: bytes = resp["Body"].read()
        return body

    def exists(self, key: str) -> bool:
        clean = self._clean_key(key)
        try:
            self._client.head_object(Bucket=self._bucket, Key=clean)
            return True
        except Exception:
            return False

    def delete(self, key: str) -> None:
        clean = self._clean_key(key)
        self._client.delete_object(Bucket=self._bucket, Key=clean)

    def delete_prefix(self, prefix: str) -> int:
        clean = self._clean_key(prefix).rstrip("/") + "/"
        removed = 0
        continuation: str | None = None
        while True:
            kwargs: dict[str, Any] = {"Bucket": self._bucket, "Prefix": clean}
            if continuation:
                kwargs["ContinuationToken"] = continuation
            resp = self._client.list_objects_v2(**kwargs)
            contents = resp.get("Contents", [])
            if contents:
                objects = [{"Key": obj["Key"]} for obj in contents]
                self._client.delete_objects(Bucket=self._bucket, Delete={"Objects": objects})
                removed += len(objects)
            if not resp.get("IsTruncated"):
                break
            continuation = resp.get("NextContinuationToken")
        return removed
