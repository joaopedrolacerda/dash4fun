import assert from 'node:assert/strict';
import test from 'node:test';
import { expandMongoLists, parseMongoJsonFields, type MongoWidgetSource } from '../DataSourceHelpers.ts';

const source: MongoWidgetSource = {
  kind: 'mongodb', uriEnv: 'MONGODB_URI', database: 'demo', collection: 'events',
  mode: 'find', filterJson: '{"active":true}', sortJson: '{"date":-1}', limit: 36,
  labelField: '_id', valueFields: 'total',
};

test('preview keeps find intact and preserves its filter, sort and limits', () => {
  const path = 'data.departments';
  const preview = expandMongoLists(source, [path]);
  assert.equal(source.mode, 'find');
  assert.equal(preview.mode, 'aggregate');
  assert.deepEqual(parseMongoJsonFields(preview).pipeline, [
    { $match: { active: true } }, { $sort: { date: -1 } }, { $limit: 36 },
    { $unwind: '$data.departments' }, { $limit: 36 },
  ]);
  assert.equal(expandMongoLists(source, []), source);
});

test('nested lists extend the current aggregate pipeline in order', () => {
  const aggregate = { ...source, mode: 'aggregate' as const, pipelineJson: '[{"$limit":10}]' };
  const preview = expandMongoLists(aggregate, ['data.departments', 'data.departments.teams']);
  // The card filter (kept from find mode) runs before the aggregate pipeline.
  assert.deepEqual(parseMongoJsonFields(preview).pipeline, [
    { $match: { active: true } }, { $limit: 10 }, { $unwind: '$data.departments' },
    { $unwind: '$data.departments.teams' }, { $limit: 36 },
  ]);
  assert.throws(() => expandMongoLists(source, ['$bad']));
});
