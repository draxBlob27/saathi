import logging
import os
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from server import store


TOPIC_ARN = re.compile(
    r"arn:aws[a-z-]*:sns:(?P<region>[a-z]{2}(?:-[a-z0-9]+)+-\d+):[0-9]{12}:[A-Za-z0-9_-]{1,256}"
)
SUBJECT = "Saathi update"
MESSAGE = "A new update is available. Open Saathi and sign in to view it."
BATCH_SIZE = 5
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Settings:
    token_hash: str
    topic_arn: str
    region: str

    @classmethod
    def from_env(cls, pool_id: str | None) -> "Settings | None":
        from server.identity import CARE_ID, storage_key

        topic = os.environ.get("SAATHI_SNS_TOPIC_ARN", "").strip()
        care_id = os.environ.get("SAATHI_SNS_CARE_ID", "").strip()
        if not (topic or care_id):
            return None
        match = TOPIC_ARN.fullmatch(topic)
        if pool_id is None or not match or not CARE_ID.fullmatch(care_id):
            logger.warning("Caretaker alert setup requires a Cognito pool, care ID and standard SNS topic.")
            return None
        return cls(storage_key(pool_id, care_id), topic, match["region"])

    def applies_to(self, token_hash: str) -> bool:
        return token_hash.startswith("cognito:") and token_hash == self.token_hash


def sns_client(region: str):
    import boto3

    return boto3.client(
        "sns",
        region_name=region,
        config=Config(connect_timeout=3, read_timeout=5, retries={"total_max_attempts": 1}),
    )


def flush(db_path: Path, settings: Settings | None, *, now: datetime | None = None) -> int:
    if settings is None:
        return 0

    delivered = 0
    client = None
    for _ in range(BATCH_SIZE):
        job = store.claim_delivery(db_path, settings, now or datetime.now(UTC))
        if job is None:
            break
        try:
            if client is None:
                client = sns_client(settings.region)
            if not store.delivery_pending(db_path, settings, job):
                continue
            client.publish(TopicArn=settings.topic_arn, Subject=SUBJECT, Message=MESSAGE)
        except (BotoCoreError, ClientError):
            logger.warning("SNS could not accept a caretaker alert (attempt %s).", job.attempt)
            store.finish_delivery(db_path, job, now or datetime.now(UTC), delivered=False)
        else:
            store.finish_delivery(db_path, job, now or datetime.now(UTC), delivered=True)
            delivered += 1
    return delivered
