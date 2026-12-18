"""Local AWS Strands graph for a consent-authorized, fictional case.

The graph runs deterministic Python steps. Clinical fields come from the
confirmed call transcript and fictional source records.
"""
from collections.abc import Callable
from functools import partial
from pathlib import Path
import json
from time import perf_counter

from strands.multiagent import GraphBuilder
from strands.multiagent.base import MultiAgentBase, MultiAgentResult, Status


VOICE = Path(__file__).parent.parent / "voice"
SCRIPT = json.loads((VOICE / "lines.json").read_text(encoding="utf-8"))
GENERIC = json.loads((VOICE / "generic.json").read_text(encoding="utf-8"))
RECORDS = {
    "rx-01": {
        "id": "rx-01",
        "title": "Knee care prescription",
        "date": "2026-11-23",
        "author": "Dr. Meera Rao",
        "lines": [
            "Savita Sharma · Bilateral knee osteoarthritis",
            "Physiotherapy referral for supervised knee exercises.",
            "Keep a diary of pain and morning stiffness. Bring current medicines to review.",
        ],
    },
    "rx-02": {
        "id": "rx-02",
        "title": "Mobility assessment",
        "date": "2026-09-09",
        "author": "Dr. Meera Rao",
        "lines": [
            "Savita Sharma · Follow-up for arthritis",
            "Usually walks independently for around 20 minutes each morning.",
            "Discussed knee support. Current medication list unavailable at this visit.",
        ],
    },
}


def get_record(record_id: str) -> dict | None:
    return RECORDS.get(record_id)


def capture_report(transcript: str | None, original_script: bool) -> dict:
    if transcript is not None:
        return {
            "transcript": transcript,
            "translation": "",
            "summary": "The patient recorded a new message in Hindi. Review the confirmed transcript below.",
        }
    return {
        "transcript": (SCRIPT if original_script else GENERIC)["report"]["hindi"],
        "translation": GENERIC["report"]["english"],
        "summary": (
            "The patient reports three days of worse knee pain and difficulty getting out of bed "
            "today, and mentions heavy fog yesterday."
        ),
    }


def link_history(patient: dict) -> dict:
    if not patient["demo"]:
        return {"records": [], "history": [patient["history"]] if patient["history"] else []}
    return {
        "records": [
            {key: record[key] for key in ("id", "title", "date")}
            for record in RECORDS.values()
        ],
        "history": [record["lines"][1] for record in RECORDS.values()],
    }


def assemble_packet(report: dict, history: dict) -> dict:
    checks = []
    if not report["translation"]:
        checks.append("Speech recognition can miss words. Confirm any unclear details with the patient.")
    else:
        checks.append("Pain severity and ability to bear weight were not established on this call.")
    for record in history["records"]:
        if record["id"] == "rx-01":
            checks.append("Confirm whether the prescribed physiotherapy has started.")
        if record["id"] == "rx-02":
            checks.append("The mobility assessment lacks a current medication list.")
    return {**report, **history, "uncertainties": checks}


class PacketStep(MultiAgentBase):
    """Adapt a local function to a Strands graph node with a per-run output."""

    def __init__(self, name: str, run: Callable[[], dict]):
        super().__init__()
        self.id = name
        self.run = run
        self.output: dict | None = None
        self.elapsed_ms = 0.0

    async def invoke_async(self, task, invocation_state=None, **kwargs):
        start = perf_counter()
        self.output = self.run()
        self.elapsed_ms = (perf_counter() - start) * 1000
        return MultiAgentResult(status=Status.COMPLETED, execution_count=1)


def build_packet(recipient: str, transcript: str | None = None, *, patient: dict, doctor: dict) -> dict:
    if recipient not in {"primary", "covering"}:
        raise ValueError("Unknown recipient")
    graph = GraphBuilder()
    graph.set_execution_timeout(5)
    original_script = patient["demo"] and doctor["demo"]
    report = PacketStep("Read Hindi report", partial(capture_report, transcript, original_script))
    history = PacketStep("Link source records", partial(link_history, patient))
    # Strands joins the report and history branches before assembling the packet.
    gaps = PacketStep("Flag missing details", lambda: assemble_packet(report.output, history.output))
    steps = [report, history, gaps]
    for step in steps:
        graph.add_node(step, step.id)
    graph.add_edge(report.id, gaps.id)
    graph.add_edge(history.id, gaps.id)
    graph.set_entry_point(report.id)
    graph.set_entry_point(history.id)
    result = graph.build()(recipient)
    if result.status != Status.COMPLETED or any(step.output is None for step in steps):
        raise RuntimeError("Incomplete clinician handoff")
    return {
        **gaps.output,
        "trace": [{"name": step.id, "durationMs": step.elapsed_ms} for step in steps],
    }
