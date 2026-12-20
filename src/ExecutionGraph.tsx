import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  CircleCheck, ClipboardList, Clock3, FileText, Files, GitFork, Hourglass,
  Languages, LockKeyhole, MessageSquareText, PencilLine, TriangleAlert, Workflow,
} from 'lucide-react'
import type { Journey } from './api'
import { useText } from './language'
import './graph.css'

const steps = {
  report: { icon: Languages, name: ['Read Hindi report', 'हिंदी रिपोर्ट पढ़ें'] },
  history: { icon: Files, name: ['Link source records', 'मूल रिकॉर्ड जोड़ें'] },
  draft: { icon: PencilLine, name: ['Draft English summary', 'अंग्रेज़ी सारांश बनाएँ'] },
  questions: { icon: MessageSquareText, name: ['Find follow-up questions', 'पूछने वाले सवाल ढूँढें'] },
  packet: { icon: ClipboardList, name: ['Prepare handoff', 'डॉक्टर के लिए अनुरोध तैयार करें'] },
  gaps: { icon: MessageSquareText, name: ['Flag missing details', 'अधूरी जानकारी चिह्नित करें'] },
} as const

type Trace = Journey['trace'][number]
type Node = { key: string; step: Trace; inputs: string[] }
type Text = ReturnType<typeof useText>

const legacySteps = new Map<string, keyof typeof steps>(Object.entries(steps).map(([id, step]) => [step.name[0], id as keyof typeof steps]))

function stepKind(step: Trace) {
  return (step.id && Object.hasOwn(steps, step.id) ? step.id as keyof typeof steps : undefined)
    ?? legacySteps.get(step.name)
}

function stepLabel(step: Trace, t: Text) {
  const kind = stepKind(step)
  return kind ? t(steps[kind].name[0], steps[kind].name[1]) : step.name
}

function stepDetail(step: Trace, t: Text) {
  switch (step.detail) {
    case 'Confirmed message':
      return t('Used the Hindi message confirmed by the patient.', 'मरीज़ के पुष्टि किए हुए हिंदी संदेश का इस्तेमाल किया।')
    case 'Scripted message':
      return t('Used the scripted Hindi message from the demo call.', 'डेमो कॉल का पहले से लिखा हिंदी संदेश इस्तेमाल किया।')
    case 'Bedrock draft':
      return t('Amazon Bedrock drafted the English summary for the clinician to verify.', 'डॉक्टर की पुष्टि के लिए Amazon Bedrock ने अंग्रेज़ी सारांश का मसौदा बनाया।')
    case 'Local summary':
      return t('Used the summary prepared on the server.', 'सर्वर पर तैयार सारांश का इस्तेमाल किया।')
    case 'Local fallback':
      return t('A Bedrock draft was unavailable. Used the summary prepared on the server.', 'Bedrock का मसौदा उपलब्ध नहीं था। सर्वर पर तैयार सारांश का इस्तेमाल किया।')
    case 'Ready for clinician review':
      return t('Combined the report, source links and follow-up questions for the clinician to review.', 'डॉक्टर की समीक्षा के लिए रिपोर्ट, मूल रिकॉर्ड के लिंक और आगे के सवाल एक साथ रखे।')
  }

  const count = step.detail?.match(/^(Records linked|Questions prepared): (\d+)$/)
  if (count) {
    const value = new Intl.NumberFormat(t('en-IN', 'hi-IN')).format(Number(count[2]))
    if (count[1] === 'Records linked') {
      if (count[2] === '0') return t('No source records were available to link.', 'जोड़ने के लिए कोई मूल रिकॉर्ड उपलब्ध नहीं था।')
      return t(`Linked ${value} source ${count[2] === '1' ? 'record' : 'records'}.`, `${value} मूल रिकॉर्ड जोड़े गए।`)
    }
    return t(`Prepared ${value} follow-up ${count[2] === '1' ? 'question' : 'questions'}.`, `आगे के लिए ${value} सवाल तैयार किए गए।`)
  }

  return step.detail || t('The server recorded the timing for this step.', 'सर्वर ने इस चरण में लगा समय दर्ज किया।')
}

function buildLayers(trace: Trace[]) {
  const keys = new Map(trace.flatMap((step, index) => step.id ? [[step.id, `node-${index}`] as const] : []))
  const nodes: Node[] = trace.map((step, index) => ({
    key: `node-${index}`,
    step,
    inputs: (step.dependsOn ?? []).flatMap(id => keys.get(id) ?? []),
  }))
  const layers: Node[][] = []
  const positions = new Map<string, number>()
  let remaining = nodes

  while (remaining.length) {
    const layer = remaining.filter(node => node.inputs.every(input => positions.has(input)))
    if (!layer.length) {
      layers.push(remaining)
      break
    }
    const center = (node: Node) => node.inputs.length
      ? node.inputs.reduce((sum, input) => sum + (positions.get(input) ?? 0), 0) / node.inputs.length
      : 0
    layer.sort((a, b) => center(a) - center(b))
    layer.forEach((node, index) => positions.set(node.key, (index + 0.5) / layer.length))
    layers.push(layer)
    remaining = remaining.filter(node => !layer.includes(node))
  }

  return { nodes, layers }
}

function useConnectors(layers: Node[][]) {
  const canvas = useRef<HTMLDivElement>(null)
  const [paths, setPaths] = useState<{ from: string; to: string; path: string }[]>([])

  useLayoutEffect(() => {
    const element = canvas.current
    if (!element) return

    const cards = Array.from(element.querySelectorAll<HTMLButtonElement>('[data-graph-node]'))
    const measure = () => {
      const frame = element.getBoundingClientRect()
      const coordinates = new Map(cards.map(card => [card.dataset.graphNode, card.getBoundingClientRect()]))
      const paths = layers.flatMap(layer => layer.flatMap(node => {
        const target = coordinates.get(node.key)
        if (!target) return []
        return node.inputs.flatMap(from => {
          const source = coordinates.get(from)
          if (!source || source.bottom >= target.top) return []

          const x1 = source.left + source.width / 2 - frame.left - element.clientLeft
          const y1 = source.bottom - frame.top - element.clientTop
          const x2 = target.left + target.width / 2 - frame.left - element.clientLeft
          const y2 = target.top - frame.top - element.clientTop
          const bend = (y1 + y2) / 2
          return [{ from, to: node.key, path: `M${x1} ${y1} C${x1} ${bend},${x2} ${bend},${x2} ${y2}` }]
        })
      }))
      setPaths(paths)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    cards.forEach(card => observer.observe(card))
    return () => observer.disconnect()
  }, [layers])

  return { canvas, paths }
}

function duration(ms: number, t: Text, total = false) {
  const value = !total && ms < 1 ? '<1' : new Intl.NumberFormat(t('en-IN', 'hi-IN')).format(Math.round(ms))
  return t(`${value} ms`, `${value} मि.से.`)
}

export function ExecutionGraph({ journey, preparing = false }: { journey: Journey; preparing?: boolean }) {
  const t = useText()
  const titleId = useId()
  const hasTrace = journey.trace.length > 0
  const refused = journey.consent === 'declined'
  const ready = Boolean(journey.recipient)
  const StatusIcon = hasTrace ? CircleCheck : preparing ? Hourglass : ready ? FileText : LockKeyhole
  const status = hasTrace ? t('Run complete', 'प्रक्रिया पूरी हुई') : preparing
    ? t('Preparing handoff', 'अनुरोध तैयार हो रहा है')
    : ready ? t('Handoff available', 'अनुरोध उपलब्ध है')
      : refused ? t('Sharing declined', 'साझा करने की अनुमति नहीं मिली')
        : t('Awaiting authorization', 'अनुमति का इंतज़ार')

  return (
    <section className="panel execution-graph" aria-labelledby={titleId}>
      <header className="execution-head">
        <div>
          <p className="execution-brand"><Workflow size={17} aria-hidden="true" /> AWS Strands</p>
          <h2 id={titleId}>{t('Handoff execution', 'अनुरोध तैयार करने की प्रक्रिया')}</h2>
        </div>
        <div className="execution-status" data-complete={hasTrace || undefined}>
          <span><StatusIcon size={16} aria-hidden="true" />{status}</span>
          {hasTrace && journey.handoffMs !== null && (
            <span><Clock3 size={15} aria-hidden="true" /> {duration(journey.handoffMs, t, true)} {t('total', 'कुल')}</span>
          )}
        </div>
      </header>
      {hasTrace ? <GraphRun key={journey.id} trace={journey.trace} fictional={journey.patient.demo} /> : (
        <div className="execution-empty" role="status">
          <span className="execution-empty-icon"><StatusIcon size={25} aria-hidden="true" /></span>
          <div>
            <h3>{preparing ? t('Running on the server', 'सर्वर पर प्रक्रिया चल रही है') : t('No execution recorded', 'अभी कोई प्रक्रिया दर्ज नहीं है')}</h3>
            <p>{preparing
              ? t('The steps and their timings will appear here when the handoff is ready.', 'अनुरोध तैयार होने पर यहाँ हर चरण और उसमें लगा समय दिखेगा।')
              : ready
                ? t('This handoff is ready for its assigned clinician.', 'यह अनुरोध नियुक्त डॉक्टर के लिए तैयार है।')
                : refused
                  ? t('Records stay private from the covering clinician. The request remains open with the regular doctor.', 'वैकल्पिक डॉक्टर रिकॉर्ड नहीं देख सकते। अनुरोध नियमित डॉक्टर के पास खुला है।')
                  : t('The graph runs after the regular doctor is reached or the patient agrees to share records with a covering clinician.', 'नियमित डॉक्टर से संपर्क होने पर या मरीज़ की अनुमति से वैकल्पिक डॉक्टर के साथ रिकॉर्ड साझा करने पर प्रक्रिया शुरू होगी।')}</p>
          </div>
        </div>
      )}
    </section>
  )
}

function GraphRun({ trace, fictional }: { trace: Trace[]; fictional: boolean }) {
  const t = useText()
  const detailId = useId()
  const [selectedKey, setSelectedKey] = useState<string>()
  const { nodes, layers } = useMemo(() => buildLayers(trace), [trace])
  const { canvas, paths } = useConnectors(layers)
  const selected = nodes.find(node => node.key === selectedKey) ?? layers[0][0]
  const inputs = selected.inputs.flatMap(id => nodes.find(node => node.key === id) ?? [])
  const legacy = trace.every(step => !step.id)
  const hasFallback = trace.some(step => step.status === 'fallback')
  const hasBedrockDraft = trace.some(step => step.detail === 'Bedrock draft')
  const runContext = hasFallback
    ? t('Server execution · Bedrock unavailable, local fallback used', 'सर्वर पर चली प्रक्रिया · Bedrock उपलब्ध नहीं था, स्थानीय सारांश का इस्तेमाल हुआ')
    : hasBedrockDraft
      ? t('Server execution · Amazon Bedrock draft', 'सर्वर पर चली प्रक्रिया · Amazon Bedrock का मसौदा')
      : t('Server execution · Local Strands workflow', 'सर्वर पर चली प्रक्रिया · स्थानीय Strands प्रक्रिया')

  return (
    <>
      <p className="execution-context">{runContext}{fictional && ` · ${t('Fictional patient profile', 'काल्पनिक मरीज़ की प्रोफ़ाइल')}`}</p>
      {legacy && <p className="execution-legacy">{t('Earlier logs contain step timings only.', 'पुराने लॉग में केवल हर चरण में लगा समय दर्ज है।')}</p>}
      <div className="execution-canvas" ref={canvas} data-legacy={legacy || undefined}>
        <svg aria-hidden="true" focusable="false" className="execution-edges" width="100%" height="100%">
          <defs>
            <marker id={`${detailId}-arrow`} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto" markerUnits="userSpaceOnUse">
              <polygon points="0,0 6,3 0,6" />
            </marker>
            <marker className="execution-marker-active" id={`${detailId}-arrow-active`} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse">
              <polygon points="0,0 7,3.5 0,7" />
            </marker>
          </defs>
          {paths.map(({ from, to, path }) => {
            const active = selected.key === from || selected.key === to
            return <path key={`${from}:${to}`} d={path} data-active={active || undefined} markerEnd={`url(#${detailId}-arrow${active ? '-active' : ''})`} />
          })}
        </svg>
        {layers.map(layer => (
          <div className="execution-layer" key={layer[0].key} data-single={layer.length === 1 || undefined}>
            {layer.map(({ key, step }) => {
              const kind = stepKind(step)
              const Icon = kind ? steps[kind].icon : FileText
              const fallback = step.status === 'fallback'
              const StepStatus = fallback ? TriangleAlert : CircleCheck
              return (
                <button type="button" className="execution-node" data-graph-node={key} key={key} aria-pressed={selected.key === key}
                  aria-controls={detailId} onClick={() => setSelectedKey(key)}>
                  <span className="execution-node-icon"><Icon size={19} aria-hidden="true" /></span>
                  <span className="execution-node-body">
                    <strong>{stepLabel(step, t)}</strong>
                    <span className="execution-node-meta">
                      <span className="execution-step-status" data-fallback={fallback || undefined}><StepStatus size={13} aria-hidden="true" />{fallback ? t('Local fallback', 'स्थानीय सारांश') : t('Complete', 'पूरा हुआ')}</span>
                      <span>{duration(step.durationMs, t)}</span>
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        ))}
      </div>
      <div id={detailId} className="execution-inspector" aria-live="polite" aria-atomic="true">
        <span className="execution-inspector-icon"><GitFork size={20} aria-hidden="true" /></span>
        <div>
          <h3>{stepLabel(selected.step, t)}</h3>
          <p>{stepDetail(selected.step, t)}</p>
          {inputs.length > 0 && (
            <p className="execution-inputs">{t('Uses outputs from', 'इन चरणों के नतीजे इस्तेमाल करता है')} <strong>{new Intl.ListFormat(t('en-IN', 'hi-IN')).format(inputs.map(node => stepLabel(node.step, t)))}</strong></p>
          )}
        </div>
      </div>
    </>
  )
}
