from __future__ import annotations

import json
import sqlite3
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


DB_PATH = Path(__file__).with_name("hypoguard.db")
RiskLevel = Literal["낮음", "주의", "높음"]

SYMPTOM_RULES = [
    ("손 떨림", ["손이 떨", "손 떨림", "떨림", "온몸 떨림"], 2),
    ("식은땀", ["식은땀", "땀"], 2),
    ("어지러움", ["어지", "현기증"], 2),
    ("두통", ["두통", "머리 아"], 2),
    ("불안", ["불안"], 1),
    ("저림", ["저림", "손끝", "입술"], 1),
    ("시야 흐림", ["시야", "흐림", "눈앞"], 2),
    ("말 어눌", ["말이 어눌", "말 어눌"], 3),
    ("실신", ["실신", "의식", "경련", "혼란"], 4),
]

ACTIVITY_RULES = [
    ("운동 후", ["운동", "뛰", "걷", "활동"], 2),
    ("이동", ["이동", "버스", "지하철"], 1),
    ("수면 전", ["수면", "자기 전", "밤"], 1),
    ("공부 중", ["공부", "수업", "집중"], 0),
]


class AnalyzeRequest(BaseModel):
    raw_text: str = Field(min_length=1)
    meal_status: str = "알 수 없음"
    activity: str = "알 수 없음"
    glucose_value: float | None = None


class AnalysisResult(BaseModel):
    raw_text: str
    symptoms: list[str]
    activity: str
    meal_status: str
    glucose_value: float | None
    risk_score: int
    risk_level: RiskLevel
    guide_text: str


class RecordOut(AnalysisResult):
    id: int
    created_at: str


class WeeklyReport(BaseModel):
    total_records: int
    high_risk_records: int
    repeated_trigger: str
    common_symptoms: list[str]
    risk_time_pattern: str
    recent_records: list[RecordOut]


app = FastAPI(title="HypoGuard API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_connection() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def init_db() -> None:
    with get_connection() as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS records (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                raw_text TEXT NOT NULL,
                symptoms TEXT NOT NULL,
                activity TEXT NOT NULL,
                meal_status TEXT NOT NULL,
                glucose_value REAL,
                risk_score INTEGER NOT NULL,
                risk_level TEXT NOT NULL,
                guide_text TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        count = connection.execute("SELECT COUNT(*) FROM records").fetchone()[0]
        if count == 0:
            seed_records(connection)


def seed_records(connection: sqlite3.Connection) -> None:
    examples = [
        ("운동 후 손이 떨리고 식은땀이 났어요", "공복", "운동 후", None, 0),
        ("아침을 거르고 이동 중에 어지러웠어요", "공복", "이동", 68, 1),
        ("수업 중 집중이 안 되고 식은땀이 났어요", "알 수 없음", "공부 중", None, 2),
        ("저녁 식후에는 상태가 괜찮았어요", "식후", "이동", 112, 3),
        ("밤에 손끝이 저리고 불안했어요", "알 수 없음", "수면 전", None, 4),
    ]
    now = datetime.now()
    for raw_text, meal_status, activity, glucose_value, days_ago in examples:
        result = analyze_payload(
            AnalyzeRequest(
                raw_text=raw_text,
                meal_status=meal_status,
                activity=activity,
                glucose_value=glucose_value,
            )
        )
        insert_record(connection, result, created_at=(now - timedelta(days=days_ago)).isoformat())


def analyze_payload(payload: AnalyzeRequest) -> AnalysisResult:
    text = payload.raw_text.strip()
    score = 0
    symptoms: list[str] = []

    for symptom, keywords, points in SYMPTOM_RULES:
        if any(keyword in text for keyword in keywords):
            symptoms.append(symptom)
            score += points

    detected_activity = payload.activity
    for activity, keywords, points in ACTIVITY_RULES:
        if payload.activity == activity or any(keyword in text for keyword in keywords):
            detected_activity = activity
            score += points
            break

    meal_status = payload.meal_status
    if payload.meal_status == "공복" or any(keyword in text for keyword in ["공복", "굶", "거르", "안 먹"]):
        meal_status = "공복 가능성"
        score += 2
    elif payload.meal_status == "식후":
        meal_status = "식후"

    if payload.glucose_value is not None and payload.glucose_value <= 70:
        score += 3

    risk_level = classify_risk(score)
    return AnalysisResult(
        raw_text=text,
        symptoms=symptoms,
        activity=detected_activity,
        meal_status=meal_status,
        glucose_value=payload.glucose_value,
        risk_score=score,
        risk_level=risk_level,
        guide_text=guide_for(risk_level),
    )


def classify_risk(score: int) -> RiskLevel:
    if score >= 6:
        return "높음"
    if score >= 3:
        return "주의"
    return "낮음"


def guide_for(level: RiskLevel) -> str:
    if level == "높음":
        return "위험 가능성이 있습니다. 당 섭취 후 휴식하고 상태를 확인하세요."
    if level == "주의":
        return "주의가 필요합니다. 잠시 쉬면서 증상이 반복되는지 확인하세요."
    return "현재 기록상 위험 신호는 낮습니다. 상태를 계속 관찰하세요."


def insert_record(connection: sqlite3.Connection, record: AnalysisResult, created_at: str | None = None) -> int:
    cursor = connection.execute(
        """
        INSERT INTO records (
            raw_text, symptoms, activity, meal_status, glucose_value,
            risk_score, risk_level, guide_text, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            record.raw_text,
            json.dumps(record.symptoms, ensure_ascii=False),
            record.activity,
            record.meal_status,
            record.glucose_value,
            record.risk_score,
            record.risk_level,
            record.guide_text,
            created_at or datetime.now().isoformat(),
        ),
    )
    return int(cursor.lastrowid)


def row_to_record(row: sqlite3.Row) -> RecordOut:
    return RecordOut(
        id=row["id"],
        raw_text=row["raw_text"],
        symptoms=json.loads(row["symptoms"]),
        activity=row["activity"],
        meal_status=row["meal_status"],
        glucose_value=row["glucose_value"],
        risk_score=row["risk_score"],
        risk_level=row["risk_level"],
        guide_text=row["guide_text"],
        created_at=row["created_at"],
    )


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/analyze", response_model=AnalysisResult)
def analyze(payload: AnalyzeRequest) -> AnalysisResult:
    return analyze_payload(payload)


@app.post("/api/records", response_model=RecordOut)
def create_record(payload: AnalysisResult) -> RecordOut:
    with get_connection() as connection:
        record_id = insert_record(connection, payload)
        row = connection.execute("SELECT * FROM records WHERE id = ?", (record_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=500, detail="Saved record was not found.")
        return row_to_record(row)


@app.get("/api/records", response_model=list[RecordOut])
def list_records() -> list[RecordOut]:
    with get_connection() as connection:
        rows = connection.execute("SELECT * FROM records ORDER BY created_at DESC, id DESC").fetchall()
        return [row_to_record(row) for row in rows]


@app.get("/api/report/weekly", response_model=WeeklyReport)
def weekly_report() -> WeeklyReport:
    week_start = datetime.now() - timedelta(days=7)
    with get_connection() as connection:
        rows = connection.execute(
            "SELECT * FROM records WHERE created_at >= ? ORDER BY created_at DESC, id DESC",
            (week_start.isoformat(),),
        ).fetchall()

    records = [row_to_record(row) for row in rows]
    symptom_counts = Counter(symptom for record in records for symptom in record.symptoms)
    activity_counts = Counter(
        record.activity for record in records if record.activity != "알 수 없음" and record.risk_score >= 3
    )
    hour_counts = Counter(datetime.fromisoformat(record.created_at).hour for record in records if record.risk_score >= 3)

    repeated_trigger = activity_counts.most_common(1)[0][0] if activity_counts else "반복 트리거 없음"
    common_symptoms = [item for item, _ in symptom_counts.most_common(3)] or ["증상 키워드 없음"]
    risk_time_pattern = describe_risk_time(hour_counts)

    return WeeklyReport(
        total_records=len(records),
        high_risk_records=sum(1 for record in records if record.risk_level == "높음"),
        repeated_trigger=repeated_trigger,
        common_symptoms=common_symptoms,
        risk_time_pattern=risk_time_pattern,
        recent_records=records[:5],
    )


def describe_risk_time(hour_counts: Counter[int]) -> str:
    if not hour_counts:
        return "이번 주에는 주의 이상 기록이 많지 않습니다."
    hour = hour_counts.most_common(1)[0][0]
    if 5 <= hour < 12:
        return "오전 시간대에 주의 기록이 상대적으로 많이 나타났습니다."
    if 12 <= hour < 18:
        return "오후 시간대에 주의 기록이 상대적으로 많이 나타났습니다."
    return "저녁 이후 시간대에 주의 기록이 상대적으로 많이 나타났습니다."
