import { useState } from 'react';
import { ArrowLeft, Bot, Palette, Plus, RotateCcw, Send, Table2 } from 'lucide-react';

type GoalId = 'ranking' | 'evolution' | 'share' | 'kpi' | 'flow' | 'hierarchy';
type WizardStep = 'goal' | 'variant' | 'title' | 'unit' | 'data' | 'done';

interface BranchDef {
  id: GoalId;
  label: string;
  desc: string;
  variants: { id: string; label: string }[];
  titleSuggestions: string[];
  exampleData: string;
  dataPrompt: string;
  skipUnit?: boolean;
  defaultUnit?: string;
}

const BRANCHES: Record<GoalId, BranchDef> = {
  ranking: {
    id: 'ranking',
    label: 'Comparar valores / Ranking',
    desc: 'Ver quem vendeu mais, maiores gastos ou categorias',
    variants: [
      { id: 'bar-horizontal', label: 'Barras Horizontais (ordenado)' },
      { id: 'bar', label: 'Barras Verticais' },
      { id: 'lollipop', label: 'Lollipop (minimalista)' },
    ],
    titleSuggestions: ['Ranking de Vendedores', 'Vendas por Produto', 'Custos por Área'],
    exampleData: 'Ana 45 mil, Bruno 62 mil, Carla 38 mil, Diego 54 mil',
    dataPrompt: 'Digite cada item e o valor (ex: Ana 45 mil, Bruno 62 mil, Carla 38 mil):',
  },
  evolution: {
    id: 'evolution',
    label: 'Evolução ao longo do tempo',
    desc: 'Acompanhar meses, trimestres ou anos',
    variants: [
      { id: 'line', label: 'Linha clássica' },
      { id: 'area', label: 'Área preenchida' },
      { id: 'spline', label: 'Curva suave (Spline)' },
    ],
    titleSuggestions: ['Receita Mensal', 'Crescimento de Usuários', 'Pedidos por Trimestre'],
    exampleData: 'Jan 120, Fev 150, Mar 142, Abr 195',
    dataPrompt: 'Informe o período e o valor (ex: Jan 120, Fev 150, Mar 142):',
  },
  share: {
    id: 'share',
    label: 'Partes de um todo (%)',
    desc: 'Mostrar distribuição ou participação percentual',
    variants: [
      { id: 'donut', label: 'Rosca (Donut)' },
      { id: 'pie', label: 'Pizza' },
      { id: 'semi-donut', label: 'Meia-Rosca' },
    ],
    titleSuggestions: ['Participação por Região', 'Canais de Aquisição', 'Market Share'],
    exampleData: 'SP 45% RJ 30% MG 25%',
    dataPrompt: 'Informe cada categoria e seu percentual (ex: SP 45% RJ 30% MG 25%):',
    skipUnit: true,
    defaultUnit: '%',
  },
  kpi: {
    id: 'kpi',
    label: 'Meta ou indicador único',
    desc: 'Acompanhar atingimento de meta, SLA ou progresso',
    variants: [
      { id: 'bullet', label: 'Barra de Meta (Bullet)' },
      { id: 'gauge', label: 'Velocímetro (Gauge)' },
      { id: 'progress-ring', label: 'Anel de Progresso' },
    ],
    titleSuggestions: ['Meta de Vendas', 'SLA Mensal', 'Satisfação NPS'],
    exampleData: 'atingimos 82 mil de 100 mil',
    dataPrompt: 'Diga quanto atingiu de quanto (ex: atingimos 82 mil de 100 mil):',
  },
  flow: {
    id: 'flow',
    label: 'Fluxo entre etapas',
    desc: 'Funil de conversão, tráfego ou origem → destino',
    variants: [
      { id: 'sankey', label: 'Sankey (fluxo)' },
      { id: 'funnel', label: 'Funil de etapas' },
    ],
    titleSuggestions: ['Funil de Conversão', 'Jornada do Cliente', 'Fluxo de Leads'],
    exampleData: 'Tráfego -> Site: 1000\nSite -> Carrinho: 320\nCarrinho -> Compra: 140',
    dataPrompt: 'Digite cada passagem como Origem -> Destino: valor:',
  },
  hierarchy: {
    id: 'hierarchy',
    label: 'Hierarquia / Blocos',
    desc: 'Grupos e subgrupos (ex: Empresa > Área > Time)',
    variants: [
      { id: 'treemap', label: 'Treemap (blocos)' },
      { id: 'sunburst', label: 'Sunburst (anéis)' },
      { id: 'tree', label: 'Árvore / Organograma' },
    ],
    titleSuggestions: ['Headcount por Área', 'Orçamento por Centro', 'Portfólio'],
    exampleData:
      'Empresa > Tech > Backend: 18\nEmpresa > Tech > Frontend: 12\nEmpresa > Vendas > Enterprise: 15',
    dataPrompt: 'Use ">" para níveis (ex: Empresa > Tech > Backend: 18):',
  },
};

const UNIT_CHOICES = [
  { label: 'R$ (Reais)', value: 'R$' },
  { label: '% (Percentual)', value: '%' },
  { label: 'un (Unidades)', value: 'un' },
  { label: 'Sem unidade', value: '' },
];

interface MessageBubble {
  role: 'bot' | 'user';
  text: string;
}

interface GuidedChatWizardProps {
  onComplete: (generatedText: string, chartType: string) => void;
  onPlugToDash?: (generatedText: string, chartType: string) => void;
  onOpenColors?: () => void;
  onOpenValues?: () => void;
  compact?: boolean;
}

function buildDeterministicText(
  goal: GoalId,
  variant: string,
  title: string,
  unit: string,
  rawData: string,
): string {
  const lines: string[] = [];
  const safeTitle = title.trim() || BRANCHES[goal].titleSuggestions[0];
  lines.push(`${variant} "${safeTitle}"`);
  if (unit) {
    lines.push(`@unit ${unit}`);
  }
  if (goal === 'ranking' && variant === 'bar-horizontal') {
    lines.push('@sort desc');
  }
  if (goal === 'kpi') {
    lines.push(`${safeTitle}: ${rawData.trim()}`);
  } else {
    lines.push(rawData.trim());
  }
  return lines.join('\n');
}

export function GuidedChatWizard({
  onComplete,
  onPlugToDash,
  onOpenColors,
  onOpenValues,
  compact = false,
}: GuidedChatWizardProps) {
  const [step, setStep] = useState<WizardStep>('goal');
  const [goal, setGoal] = useState<GoalId | null>(null);
  const [variant, setVariant] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [unit, setUnit] = useState<string>('');
  const [dataInput, setDataInput] = useState<string>('');
  const [generatedText, setGeneratedText] = useState<string>('');
  const [history, setHistory] = useState<MessageBubble[]>([
    {
      role: 'bot',
      text: 'Oi! Vamos montar seu gráfico passo a passo (100% sem IA). O que você quer mostrar?',
    },
  ]);

  const branch = goal ? BRANCHES[goal] : null;

  const pushExchange = (userText: string, botText: string) => {
    setHistory((prev) => [...prev, { role: 'user', text: userText }, { role: 'bot', text: botText }]);
  };

  const reset = () => {
    setStep('goal');
    setGoal(null);
    setVariant('');
    setTitle('');
    setUnit('');
    setDataInput('');
    setGeneratedText('');
    setHistory([
      {
        role: 'bot',
        text: 'Oi! Vamos montar seu gráfico passo a passo (100% sem IA). O que você quer mostrar?',
      },
    ]);
  };

  const goBack = () => {
    if (step === 'variant') setStep('goal');
    else if (step === 'title') setStep('variant');
    else if (step === 'unit') setStep('title');
    else if (step === 'data') setStep(branch?.skipUnit ? 'title' : 'unit');
    else if (step === 'done') setStep('data');
    setHistory((prev) => (prev.length >= 3 ? prev.slice(0, prev.length - 2) : prev));
  };

  const pickGoal = (id: GoalId) => {
    const b = BRANCHES[id];
    setGoal(id);
    pushExchange(b.label, 'Ótima escolha! Qual estilo visual combina mais com o que você quer?');
    setStep('variant');
  };

  const pickVariant = (vId: string, vLabel: string) => {
    setVariant(vId);
    pushExchange(vLabel, 'Qual vai ser o título do gráfico?');
    setStep('title');
  };

  const submitTitle = (chosen: string) => {
    const finalTitle = chosen.trim() || branch?.titleSuggestions[0] || 'Meu Gráfico';
    setTitle(finalTitle);
    if (branch?.skipUnit) {
      setUnit(branch.defaultUnit ?? '%');
      pushExchange(finalTitle, branch.dataPrompt);
      setStep('data');
    } else {
      pushExchange(finalTitle, 'Qual unidade você quer exibir nos valores?');
      setStep('unit');
    }
  };

  const pickUnit = (uLabel: string, uVal: string) => {
    setUnit(uVal);
    pushExchange(uLabel, branch?.dataPrompt ?? 'Informe os dados:');
    setStep('data');
  };

  const submitData = () => {
    if (!goal || !dataInput.trim()) return;
    const text = buildDeterministicText(goal, variant, title, unit, dataInput);
    setGeneratedText(text);
    pushExchange(
      dataInput.trim(),
      'Prontinho! Já gerei o gráfico ao vivo. Você pode plugar no dash, ajustar as cores ou editar os valores na tabela.',
    );
    setStep('done');
    onComplete(text, variant);
  };

  return (
    <div className={`chat-wizard ${compact ? 'chat-wizard-compact' : ''}`}>
      <div className="chat-header">
        <span className="chat-title">
          <Bot size={15} /> Assistente Guiado (sem IA)
        </span>
        <div className="chat-header-btns">
          {step !== 'goal' && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={goBack}>
              <ArrowLeft size={12} /> Voltar
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
            <RotateCcw size={12} /> Recomeçar
          </button>
        </div>
      </div>

      <div className="chat-feed">
        {history.map((msg, i) => (
          <div
            key={i}
            className={`chat-bubble ${msg.role === 'bot' ? 'chat-bubble-bot' : 'chat-bubble-user'}`}
          >
            {msg.text}
          </div>
        ))}
      </div>

      <div className="chat-controls">
        {step === 'goal' && (
          <div className="chat-options-grid">
            {(Object.values(BRANCHES) as BranchDef[]).map((b) => (
              <button
                key={b.id}
                type="button"
                className="chat-choice-card"
                onClick={() => pickGoal(b.id)}
              >
                <strong>{b.label}</strong>
                <span>{b.desc}</span>
              </button>
            ))}
          </div>
        )}

        {step === 'variant' && branch && (
          <div className="chat-options-row">
            {branch.variants.map((v) => (
              <button
                key={v.id}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => pickVariant(v.id, v.label)}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}

        {step === 'title' && branch && (
          <div className="chat-input-group">
            <div className="chat-options-row">
              {branch.titleSuggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="tpl-chip"
                  onClick={() => submitTitle(s)}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="chat-send-row">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitTitle(title)}
                placeholder="Digite o título desejado..."
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => submitTitle(title)}
              >
                <Send size={13} /> Avançar
              </button>
            </div>
          </div>
        )}

        {step === 'unit' && (
          <div className="chat-options-row">
            {UNIT_CHOICES.map((u) => (
              <button
                key={u.label}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => pickUnit(u.label, u.value)}
              >
                {u.label}
              </button>
            ))}
          </div>
        )}

        {step === 'data' && branch && (
          <div className="chat-input-group">
            <div className="chat-options-row">
              <button
                type="button"
                className="cmd-chip"
                onClick={() => setDataInput(branch.exampleData)}
              >
                Preencher exemplo
              </button>
            </div>
            <textarea
              className="chat-data-input"
              value={dataInput}
              onChange={(e) => setDataInput(e.target.value)}
              placeholder={branch.exampleData}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={submitData}
              disabled={!dataInput.trim()}
            >
              <Send size={13} /> Gerar gráfico
            </button>
          </div>
        )}

        {step === 'done' && (
          <div className="chat-options-row">
            {onPlugToDash && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onPlugToDash(generatedText, variant)}
              >
                <Plus size={13} /> Plugar no Dash
              </button>
            )}
            {onOpenColors && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenColors}>
                <Palette size={13} /> Personalizar Cores
              </button>
            )}
            {onOpenValues && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenValues}>
                <Table2 size={13} /> Editar Valores
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
              <RotateCcw size={13} /> Criar outro
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
