import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CalendarDays,
  ClipboardPen,
  Droplets,
  Home,
  ListChecks,
  Loader2,
  ShieldCheck,
  Utensils,
} from 'lucide-react'
import './App.css'

type Tab = 'home' | 'record' | 'logs' | 'report'
type RiskLevel = '낮음' | '주의' | '높음'

type AnalysisResult = {
  raw_text: string
  symptoms: string[]
  activity: string
  meal_status: string
  glucose_value: number | null
  risk_score: number
  risk_level: RiskLevel
  guide_text: string
}

type RecordItem = AnalysisResult & {
  id: number
  created_at: string
}

type WeeklyReport = {
  total_records: number
  high_risk_records: number
  repeated_trigger: string
  common_symptoms: string[]
  risk_time_pattern: string
  recent_records: RecordItem[]
}

const API_BASE = '/api'

const tabItems: Array<{ id: Tab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'record', label: 'Record', icon: ClipboardPen },
  { id: 'logs', label: 'Logs', icon: ListChecks },
  { id: 'report', label: 'Report', icon: BarChart3 },
]

const sampleText = '운동 후 손이 떨리고 식은땀이 났어요'

function formatDate(value: string) {
  return new Intl.DateTimeFormat('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function riskTone(level: RiskLevel) {
  if (level === '높음') return 'high'
  if (level === '주의') return 'medium'
  return 'low'
}

function App() {
  const [activeTab, setActiveTab] = useState<Tab>('record')
  const [rawText, setRawText] = useState(sampleText)
  const [mealStatus, setMealStatus] = useState('공복')
  const [activity, setActivity] = useState('운동 후')
  const [glucoseValue, setGlucoseValue] = useState('')
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null)
  const [records, setRecords] = useState<RecordItem[]>([])
  const [report, setReport] = useState<WeeklyReport | null>(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [status, setStatus] = useState('')
  const resultRef = useRef<HTMLDivElement | null>(null)

  const latestRecord = records[0]

  const todayLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('ko-KR', {
        month: 'long',
        day: 'numeric',
        weekday: 'short',
      }).format(new Date()),
    [],
  )

  async function loadDashboard() {
    const [recordsResponse, reportResponse] = await Promise.all([
      fetch(`${API_BASE}/records`),
      fetch(`${API_BASE}/report/weekly`),
    ])

    if (!recordsResponse.ok || !reportResponse.ok) {
      throw new Error('데이터를 불러오지 못했습니다.')
    }

    setRecords(await recordsResponse.json())
    setReport(await reportResponse.json())
  }

  useEffect(() => {
    void Promise.resolve().then(loadDashboard).catch(() => {
      setStatus('백엔드 서버를 실행하면 기록과 리포트를 불러올 수 있습니다.')
    })
  }, [])

  async function handleAnalyze() {
    if (!rawText.trim()) {
      setStatus('증상 문장을 먼저 입력하세요.')
      return
    }

    setIsAnalyzing(true)
    setStatus('')

    try {
      const analyzeResponse = await fetch(`${API_BASE}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raw_text: rawText,
          meal_status: mealStatus,
          activity,
          glucose_value: glucoseValue ? Number(glucoseValue) : null,
        }),
      })

      if (!analyzeResponse.ok) {
        throw new Error('분석 요청에 실패했습니다.')
      }

      const result = (await analyzeResponse.json()) as AnalysisResult
      setAnalysis(result)

      const saveResponse = await fetch(`${API_BASE}/records`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(result),
      })

      if (!saveResponse.ok) {
        throw new Error('기록 저장에 실패했습니다.')
      }

      await loadDashboard()
      setStatus('분석 결과가 저장되었습니다. 아래 결과를 확인하세요.')
      window.requestAnimationFrame(() => {
        resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.')
    } finally {
      setIsAnalyzing(false)
    }
  }

  const displayedAnalysis = analysis ?? latestRecord

  return (
    <main className="page-shell">
      <section className="phone-frame" aria-label="HypoGuard mobile web demo">
        <header className="app-header">
          <div>
            <p className="date-label">{todayLabel}</p>
            <h1>HypoGuard</h1>
          </div>
          <div className="header-mark" aria-hidden="true">
            <ShieldCheck size={22} />
          </div>
        </header>

        <div className="screen-scroll">
          {activeTab === 'home' && (
            <section className="screen-section">
              <div className="summary-panel">
                <p className="section-kicker">오늘의 상태</p>
                <h2>기록을 바탕으로 위험 가능성을 정리합니다.</h2>
                <p>
                  이 앱은 진단이 아니라 증상 기록, 위험도 계산, 행동 가이드를 돕는
                  발표용 MVP입니다.
                </p>
              </div>

              <div className="metric-row">
                <Metric label="이번 주 기록" value={report?.total_records ?? 0} />
                <Metric label="위험 기록" value={report?.high_risk_records ?? 0} tone="warn" />
              </div>

              <button className="primary-button" type="button" onClick={() => setActiveTab('record')}>
                새 증상 기록하기
              </button>
            </section>
          )}

          {activeTab === 'record' && (
            <section className="screen-section">
              <div className="input-panel">
                <label htmlFor="symptom-text">증상 기록</label>
                <textarea
                  id="symptom-text"
                  value={rawText}
                  onChange={(event) => setRawText(event.target.value)}
                  rows={4}
                  placeholder="예: 운동 후 손이 떨리고 식은땀이 났어요"
                />

                <FieldGroup icon={Utensils} label="식사 여부">
                  {['공복', '식후', '알 수 없음'].map((item) => (
                    <Chip
                      key={item}
                      active={mealStatus === item}
                      label={item}
                      onClick={() => setMealStatus(item)}
                    />
                  ))}
                </FieldGroup>

                <FieldGroup icon={Activity} label="활동">
                  {['운동 후', '이동', '수면 전', '공부 중'].map((item) => (
                    <Chip key={item} active={activity === item} label={item} onClick={() => setActivity(item)} />
                  ))}
                </FieldGroup>

                <label className="number-label" htmlFor="glucose">
                  혈당값 mg/dL
                </label>
                <div className="number-input">
                  <Droplets size={18} />
                  <input
                    id="glucose"
                    inputMode="numeric"
                    type="number"
                    value={glucoseValue}
                    onChange={(event) => setGlucoseValue(event.target.value)}
                    placeholder="선택 입력"
                  />
                </div>

                <button className="primary-button" type="button" onClick={handleAnalyze} disabled={isAnalyzing}>
                  {isAnalyzing ? <Loader2 className="spin" size={18} /> : <ClipboardPen size={18} />}
                  분석하기
                </button>
                <p className="safety-note">
                  이 결과는 진단이 아니라 기록 기반 위험 가능성 안내입니다.
                </p>
                {status && <p className="status-text">{status}</p>}
              </div>

              {displayedAnalysis && (
                <div ref={resultRef} className="result-anchor">
                  <AnalysisCard result={displayedAnalysis} />
                </div>
              )}
              {report && <ReportPreview report={report} />}
            </section>
          )}

          {activeTab === 'logs' && (
            <section className="screen-section">
              <div className="section-heading">
                <h2>기록 목록</h2>
                <p>최근 입력한 증상과 위험도 결과입니다.</p>
              </div>
              <div className="log-list">
                {records.map((record) => (
                  <article className="log-item" key={record.id}>
                    <div>
                      <p className="log-time">{formatDate(record.created_at)}</p>
                      <h3>{record.raw_text}</h3>
                      <p>{record.symptoms.join(', ') || '증상 키워드 없음'}</p>
                    </div>
                    <span className={`risk-pill ${riskTone(record.risk_level)}`}>{record.risk_level}</span>
                  </article>
                ))}
              </div>
            </section>
          )}

          {activeTab === 'report' && report && (
            <section className="screen-section">
              <div className="section-heading">
                <h2>주간 리포트</h2>
                <p>반복되는 상황과 위험 기록을 요약합니다.</p>
              </div>
              <div className="report-grid">
                <Metric label="총 기록" value={report.total_records} />
                <Metric label="위험 기록" value={report.high_risk_records} tone="warn" />
              </div>
              <div className="summary-panel">
                <CalendarDays size={20} />
                <h3>{report.repeated_trigger}</h3>
                <p>{report.risk_time_pattern}</p>
                <div className="tag-row">
                  {report.common_symptoms.map((symptom) => (
                    <span key={symptom}>{symptom}</span>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>

        <nav className="bottom-tabs" aria-label="Main navigation">
          {tabItems.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                className={activeTab === item.id ? 'active' : ''}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon size={20} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>
      </section>
    </main>
  )
}

function Chip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button className={active ? 'chip active' : 'chip'} type="button" onClick={onClick}>
      {label}
    </button>
  )
}

function FieldGroup({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Utensils
  label: string
  children: ReactNode
}) {
  return (
    <div className="field-group">
      <div className="field-title">
        <Icon size={17} />
        <span>{label}</span>
      </div>
      <div className="chip-row">{children}</div>
    </div>
  )
}

function AnalysisCard({ result }: { result: AnalysisResult }) {
  return (
    <article className={`analysis-panel ${riskTone(result.risk_level)}`}>
      <div className="analysis-top">
        <div>
          <p className="section-kicker">최근 분석 결과</p>
          <h2>{result.risk_level}</h2>
        </div>
        <div className="score-circle">
          <span>{result.risk_score}</span>
          <small>score</small>
        </div>
      </div>

      <div className="structured-list">
        <DataRow label="증상" value={result.symptoms.join(', ') || '감지된 키워드 없음'} />
        <DataRow label="활동" value={result.activity} />
        <DataRow label="식사" value={result.meal_status} />
      </div>

      <div className="guide-box">
        <AlertTriangle size={18} />
        <p>{result.guide_text}</p>
      </div>
    </article>
  )
}

function DataRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="data-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function Metric({ label, value, tone = 'default' }: { label: string; value: number; tone?: 'default' | 'warn' }) {
  return (
    <div className={`metric ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function ReportPreview({ report }: { report: WeeklyReport }) {
  return (
    <article className="report-preview">
      <div className="preview-header">
        <BarChart3 size={19} />
        <h2>주간 리포트</h2>
      </div>
      <div className="metric-row compact">
        <Metric label="기록" value={report.total_records} />
        <Metric label="위험" value={report.high_risk_records} tone="warn" />
      </div>
      <p>
        반복 트리거는 <strong>{report.repeated_trigger}</strong>로 나타났습니다.
      </p>
    </article>
  )
}

export default App
