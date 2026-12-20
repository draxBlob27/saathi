"""Local AWS Strands graph for a consent-authorized, fictional case.

Only the draft node can opt into Bedrock. Source selection and questions
always use the original report and authorized history locally.
"""
import asyncio
import json
import re
from collections.abc import Callable
from functools import partial
from pathlib import Path
from time import perf_counter

from strands.multiagent import GraphBuilder
from strands.multiagent.base import MultiAgentBase, MultiAgentResult, Status

from server import bedrock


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


# These are topics to check, never diagnoses. A mention may be a question or denial.
TOPICS = {
    "knee": r"घुटन[ाेो]|\bknees?\b",
    "pain": r"दर्द|पीड़ा|\b(?:pain|hurts?|aches?)\b",
    "mobility": r"चलने|चलना|चल (?:नहीं )?पा|उठना|उठने|सैर|\b(?:walk\w*|mobility|out of bed)\b",
    "fog": r"कोहर|धुंध|\bfog(?:gy)?\b",
    "cold weather": r"ठंड का मौसम|ठंडी हवा|सर्दियों|\b(?:winter|cold weather)\b",
    "medication": r"दवा|दवाई|गोली|\b(?:medicines?|medications?|pills?)\b",
    "fever": r"बुखार|\bfever\b",
    "cough": r"खाँसी|खांसी|\bcough\w*\b",
    "dizziness": r"चक्कर|\bdizz(?:y|iness)\b",
}
StepResult = tuple[dict, str]


def capture_report(transcript: str | None, original_script: bool) -> StepResult:
    scripted = transcript is None
    if transcript is None:
        transcript = (SCRIPT if original_script else GENERIC)["report"]["hindi"]
    topics = [topic for topic, pattern in TOPICS.items() if re.search(pattern, transcript, re.I)]
    return {
        "transcript": transcript,
        "scripted": scripted,
        "topics": topics,
    }, "Scripted message" if scripted else "Confirmed message"


# Match evidence in the source sentences, independent of record IDs and line order.
EVIDENCE = {
    "baseline": r"\b(?:usually|normally|baseline|independently)\b.*\bwalk\w*|\bwalk\w*.*\b(?:independently|minutes)\b",
    "referral": r"\b(?:physiotherapy|physical therapy) referral\b|\breferred (?:for|to) (?:physiotherapy|physical therapy)\b",
    "missing_list": r"\b(?:medication|medicine) list (?:is |was )?(?:missing|unavailable|unknown|not available|not recorded)\b",
}


def link_history(patient: dict) -> StepResult:
    records = list(RECORDS.values()) if patient["demo"] else []
    links = [{key: record[key] for key in ("id", "title", "date")} for record in records]
    sources = [(record["title"], record["lines"]) for record in records]
    notes = [] if patient["demo"] or not patient["history"] else [patient["history"]]
    if notes:
        sources.append(("Patient history", notes))

    evidence = {}
    for title, lines in sources:
        for line in lines:
            for sentence in re.split(r"(?<=[.!?।])\s+", line):
                for key, pattern in EVIDENCE.items():
                    if not re.search(pattern, sentence, re.I):
                        continue
                    if key != "missing_list" and re.search(r"\b(no|not|never|declined|cancelled)\b", sentence, re.I):
                        continue
                    evidence.setdefault(key, (title, sentence))
    return {
        "records": links,
        "history": notes,
        "evidence": evidence,
    }, f"Records linked: {len(links)}"


def find_questions(report: dict, history: dict) -> StepResult:
    topics = set(report["topics"])
    text = report["transcript"]
    evidence = history["evidence"]
    checks = []
    context = list(history["history"])
    movement = "mobility" in topics or {"knee", "pain"} <= topics

    if movement and topics.intersection({"fog", "cold weather"}):
        weather = "fog" if "fog" in topics else "cold weather"
        checks.append(f"Did the {weather} limit outdoor plans, or was moving indoors also difficult?")
    if "pain" in topics and not re.search(r"\d+\s*(?:/|out of)\s*(?:10|१०)\b|(?:१०|10) में से", text):
        checks.append("How much pain, if any, is there now on a scale of 0 to 10?")
    if movement:
        if "baseline" in evidence:
            duration = re.search(r"\b(\d+) minutes?\b", evidence["baseline"][1], re.I)
            baseline = f"usual walk of {duration[1]} minutes" if duration else "usual walk"
            checks.append(f"How long can the patient walk today compared with their {baseline}?")
        else:
            checks.append("What has changed, if anything, about walking or standing?")
        if "referral" in evidence and not re.search(r"फिजियो|फ़िज़ियो|physiotherapy|physical therapy", text, re.I):
            checks.append("Has the patient started the physiotherapy mentioned in the referral?")
    if topics.intersection({"fever", "cough", "dizziness"}):
        checks.append("Which symptoms are present now and when did they begin?")
    if "medication" in topics or "missing_list" in evidence:
        checks.append("Which medicines is the patient taking now?")
    if not checks:
        checks.append("What would the patient like the clinician to help with?")

    if history["records"]:
        for key, (title, sentence) in evidence.items():
            if movement or key == "missing_list":
                context.append(f"{title} — {sentence}")
    return {
        "uncertainties": checks,
        "history": list(dict.fromkeys(context)),
        "records": history["records"],
    }, f"Questions prepared: {len(checks)}"


def draft_summary(report: dict, *, use_bedrock: bool) -> StepResult:
    text = report["transcript"]
    if use_bedrock and (draft := bedrock.draft_english(text)):
        return {"transcript": text, **draft.model_dump(), "assistance": "bedrock"}, "Bedrock draft"

    if report["scripted"]:
        translation = GENERIC["report"]["english"]
        summary = (
            "The patient reports three days of worse knee pain and difficulty getting out of bed "
            "today, and mentions heavy fog yesterday."
        )
    else:
        translation = ""
        topics = report["topics"]
        summary = "Review the confirmed Hindi message with the patient."
        if topics:
            labels = " and ".join(topics) if len(topics) <= 2 else ", ".join(topics[:-1]) + " and " + topics[-1]
            summary = f"The message mentions {labels}. " + summary
    return {
        "transcript": text,
        "translation": translation,
        "summary": summary,
        "assistance": "fallback" if use_bedrock else "local",
    }, "Local fallback" if use_bedrock else "Local summary"


def assemble_packet(questions: dict, draft: dict) -> StepResult:
    return {**draft, **questions}, "Ready for clinician review"


class PacketStep(MultiAgentBase):
    """Keep each run's outputs private. Only publish aggregate results in the trace."""

    def __init__(self, key: str, name: str, run: Callable[..., StepResult], *parents: "PacketStep"):
        super().__init__()
        self.id = key
        self.name = name
        self.run = run
        self.parents = parents
        self.output: dict | None = None

    async def invoke_async(self, task, invocation_state=None, **kwargs):
        start = perf_counter()
        # Yield while the SDK waits so independent local branches can finish.
        self.output, detail = await asyncio.to_thread(self.run, *(parent.output for parent in self.parents))
        self.trace = {
            "id": self.id,
            "dependsOn": [parent.id for parent in self.parents],
            "name": self.name,
            "durationMs": (perf_counter() - start) * 1000,
            "detail": detail,
            "status": "fallback" if self.id == "draft" and self.output["assistance"] == "fallback" else "complete",
        }
        return MultiAgentResult(status=Status.COMPLETED, execution_count=1)


def build_packet(
    recipient: str, transcript: str | None = None, *, patient: dict, doctor: dict, use_bedrock: bool = False
) -> dict:
    if recipient not in {"primary", "covering"}:
        raise ValueError("Unknown recipient")
    graph = GraphBuilder()
    graph.set_execution_timeout(10)
    original_script = patient["demo"] and doctor["demo"]
    report = PacketStep("report", "Read Hindi report", partial(capture_report, transcript, original_script))
    history = PacketStep("history", "Link source records", partial(link_history, patient))
    questions = PacketStep("questions", "Find follow-up questions", find_questions, report, history)
    draft = PacketStep("draft", "Draft English summary", partial(draft_summary, use_bedrock=use_bedrock), report)
    packet = PacketStep("packet", "Prepare handoff", assemble_packet, questions, draft)
    steps = [report, history, questions, draft, packet]
    for step in steps:
        graph.add_node(step, step.id)
        for parent in step.parents:
            graph.add_edge(parent.id, step.id)
        if not step.parents:
            graph.set_entry_point(step.id)
    result = graph.build()(recipient)
    if result.status != Status.COMPLETED or any(step.output is None for step in steps):
        raise RuntimeError("Incomplete clinician handoff")
    return {**packet.output, "trace": [step.trace for step in steps]}
