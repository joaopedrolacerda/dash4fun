import { useState } from 'react';
import type { MongoField, MongoInspectResponse } from '../api/types';
import type { MongoWidgetSource } from './DataSourceHelpers';

const kinds = {
  text: 'Texto',
  number: 'Número',
  boolean: 'Sim/não',
  mixed: 'Tipos mistos',
  array: 'Lista',
};

interface Props {
  data: MongoInspectResponse;
  currentList?: string;
  onExplore: (path: string) => void;
  source: MongoWidgetSource;
  onSelect: (patch: Partial<MongoWidgetSource>) => void;
}

export function filterMongoFields(fields: MongoField[], search: string) {
  const term = search.trim().toLowerCase();
  return fields.filter((field) => field.path.toLowerCase().includes(term));
}

export function MongoFieldPicker({ data, source, onSelect, currentList, onExplore }: Props) {
  const [search, setSearch] = useState('');
  const label = source.labelField.trim();
  const values = source.valueFields.split(',').map((v) => v.trim()).filter(Boolean);
  const numeric = values.filter((v) => data.numeric_fields.includes(v));
  const count = values.length === 1 && data.string_fields.includes(values[0]) ? values[0] : '';
  const fields = currentList
    ? data.fields.filter(({ path }) => path === currentList || path.startsWith(currentList + '.'))
    : data.fields;
  const visible = filterMongoFields(fields, search);
  const expanded = currentList || (source.mode === 'aggregate' && source.pipelineJson?.includes('"$unwind"'));
  const rowName = expanded ? 'itens' : 'documentos';
  const selectedLabel = data.string_fields.includes(label) || data.numeric_fields.includes(label);
  const valid = Boolean(count) || (selectedLabel && numeric.length > 0 && numeric.length === values.length);

  const chooseValue = (field: MongoField) => {
    if (field.kind !== 'number') {
      onSelect({ labelField: field.path, valueFields: field.path });
      return;
    }
    const next = numeric.includes(field.path)
      ? numeric.filter((name) => name !== field.path)
      : [...numeric, field.path];
    if (next.length) onSelect({
      valueFields: next.join(', '),
      ...(!selectedLabel ? { labelField: data.suggested_label_field } : {}),
    });
  };

  return (
    <section className="mongo-picker" aria-label="Campos da consulta">
      <strong>
        {fields.length} {fields.length === 1 ? 'campo' : 'campos'} · {data.item_count}{' '}
        {data.item_count === 1 ? (expanded ? 'item' : 'documento') : rowName} na amostra
      </strong>
      <div className="mongo-selection" aria-live="polite">
        {count ? <span>Contagem por <b>{count}</b></span> : (
          <>
            <span>Rótulo · <b>{selectedLabel ? label : 'Escolha um campo'}</b></span>
            <span>Valores · <b>{numeric.join(', ') || 'Escolha um número ou use Contar'}</b></span>
          </>
        )}
        {values.length > 0 && !count && numeric.length !== values.length && (
          <small>Fora da seleção numérica · {values.filter((v) => !numeric.includes(v)).join(', ')}</small>
        )}
        {!currentList && !valid && data.suggested_value_fields.length > 0 && (
          <button type="button" className="tpl-chip" onClick={() => onSelect({
            labelField: selectedLabel ? label : data.suggested_label_field,
            valueFields: data.suggested_value_fields.join(', '),
          })}>Usar sugestão · {data.suggested_value_fields.join(', ')}</button>
        )}
      </div>
      <input type="search" aria-label="Buscar campo" placeholder="Buscar pelo nome do campo"
        value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="mongo-fields">
        {!visible.length && <p className="muted">{search.trim() ? 'Nenhum campo encontrado.' : 'Nenhum campo preenchido na amostra.'}</p>}
        {visible.map((field) => {
          const { path, kind, present, example } = field;
          const isLabel = label === path && !count;
          const isValue = kind === 'number' ? numeric.includes(path) : count === path;
          const action = kind === 'number' ? 'Valor' : 'Contar';
          return (
            <div className="mongo-field" key={path}>
              <div>
                <strong>{path}</strong>
                <small>{kinds[kind]} · {present}/{data.item_count} {data.item_count === 1 ? (expanded ? 'item' : 'documento') : rowName}</small>
                <span title={example}>{example}</span>
              </div>
              {kind === 'array' ? (
                <div className="mongo-actions">
                  <button type="button" className="tpl-chip" aria-label={`Ver itens de ${path}`}
                    onClick={() => onExplore(path)}>Ver itens</button>
                </div>
              ) : kind === 'mixed' ? (
                <small>Uniformize o tipo no pipeline</small>
              ) : (
                <div className="mongo-actions">
                  <button type="button" aria-pressed={isLabel} aria-label={`Usar ${path} como rótulo`}
                    className="tpl-chip" onClick={() => onSelect({
                      labelField: path,
                      ...(count && data.numeric_fields.length ? { valueFields: data.numeric_fields[0] } : {}),
                    })} disabled={Boolean(count) && !data.numeric_fields.length}>Rótulo</button>
                  <button type="button" className="tpl-chip" aria-pressed={isValue}
                    aria-label={kind === 'number' ? `Usar ${path} como valor` : `Contar ${rowName} por ${path}`}
                    disabled={isValue && (kind !== 'number' || numeric.length === 1)}
                    onClick={() => chooseValue(field)}>{action}</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <small>Combine valores numéricos ou use Contar para agrupar os {rowName} por um único campo.</small>
    </section>
  );
}
