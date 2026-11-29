import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function generate(spec) {
  const cases = [];
  const unique = new Map();
  const resolve = value =>
    value?.$ref
      ? value.$ref.slice(2).split('/').reduce((object, key) => object[key], spec)
      : value;

  function add(
    endpoint,
    method,
    location,
    field,
    partition,
    value,
    valid,
    technique,
    extra = {}
  ) {
    const key = JSON.stringify([
      endpoint,
      method,
      location,
      field,
      value,
      !!extra.omit,
      extra.configuredLimit
    ]);

    if (unique.has(key)) {
      const existing = unique.get(key);
      existing.partitions.push(partition);

      if (!existing.techniques.includes(technique)) {
        existing.techniques.push(technique);
      }
      if (technique === 'BVA') {
        existing.technique = 'BVA';
      }

      return;
    }

    const item = {
      id: `API-GEN-${String(cases.length + 1).padStart(4, '0')}`,
      endpoint,
      method,
      location,
      field,
      partition,
      partitions: [partition],
      value,
      valid,
      technique,
      techniques: [technique],
      ...extra
    };

    cases.push(item);
    unique.set(key, item);
  }

  for (const [endpoint, methods] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      if (!['get', 'post'].includes(method)) {
        continue;
      }

      const body = resolve(operation.requestBody)
        ?.content?.['application/x-www-form-urlencoded']?.schema;
      const fields = [
        ...Object.entries(body?.properties || {}).map(([name, schema]) => ({
          name,
          schema,
          location: 'form',
          required: body.required?.includes(name)
        })),
        ...(operation.parameters || []).map(parameter => ({
          ...parameter,
          location: parameter.in
        }))
      ];

      for (const item of fields) {
        const { name, schema, location, required } = item;

        add(
          endpoint,
          method,
          location,
          name,
          'valid-example',
          schema.example ?? schema.enum?.[0] ?? 1,
          true,
          'EP'
        );
        add(
          endpoint,
          method,
          location,
          name,
          required ? 'missing-required' : 'omitted-optional',
          null,
          !required,
          'EP',
          { omit: true }
        );

        if (schema.type === 'integer') {
          add(
            endpoint,
            method,
            location,
            name,
            'non-integer',
            'not-a-number',
            false,
            'EP'
          );
          add(
            endpoint,
            method,
            location,
            name,
            'fractional',
            1.5,
            false,
            'EP'
          );
        }

        if (schema.type === 'boolean') {
          for (const value of [false, true]) {
            add(
              endpoint,
              method,
              location,
              name,
              'boolean-member',
              value,
              true,
              'EP'
            );
          }
          add(
            endpoint,
            method,
            location,
            name,
            'non-boolean-string',
            'not-a-boolean',
            false,
            'EP'
          );
        }

        if (schema.format === 'date') {
          add(
            endpoint,
            method,
            location,
            name,
            'invalid-calendar-date',
            '2026-02-30',
            false,
            'EP'
          );
          add(
            endpoint,
            method,
            location,
            name,
            'invalid-format',
            'not-a-date',
            false,
            'EP'
          );
        }

        if (schema.format === 'email') {
          add(
            endpoint,
            method,
            location,
            name,
            'malformed-email',
            'invalid',
            false,
            'EP'
          );
        }

        if (schema.type === 'string') {
          add(
            endpoint,
            method,
            location,
            name,
            'empty-string',
            '',
            !(schema.minLength > 0) && !schema.format,
            'EP'
          );
        }

        if (schema.enum) {
          for (const value of schema.enum) {
            add(
              endpoint,
              method,
              location,
              name,
              'enum-member',
              value,
              true,
              'EP'
            );
          }
          add(
            endpoint,
            method,
            location,
            name,
            'outside-enum',
            Math.max(...schema.enum) + 1,
            false,
            'EP'
          );

          for (const boundary of [
            Math.min(...schema.enum),
            Math.max(...schema.enum)
          ]) {
            for (const delta of [-1, 0, 1]) {
              const value = boundary + delta;

              add(
                endpoint,
                method,
                location,
                name,
                `enum-boundary-${boundary}-${delta}`,
                value,
                schema.enum.includes(value),
                'BVA'
              );
            }
          }
        }

        for (const [bound, step] of [
          ['minimum', 1],
          ['maximum', 1]
        ]) {
          if (schema[bound] === undefined) {
            continue;
          }

          for (const delta of [-step, 0, step]) {
            const value = schema[bound] + delta;
            const partition =
              `${bound}${delta < 0 ? '-below' : delta > 0 ? '-above' : '-at'}`;
            const valid =
              (schema.minimum === undefined || value >= schema.minimum) &&
              (schema.maximum === undefined || value <= schema.maximum);

            add(
              endpoint,
              method,
              location,
              name,
              partition,
              value,
              valid,
              'BVA'
            );
          }
        }

        if (schema.minLength !== undefined) {
          for (const delta of [-1, 0, 1]) {
            const length = Math.max(0, schema.minLength + delta);

            add(
              endpoint,
              method,
              location,
              name,
              `minLength-${delta}`,
              'x'.repeat(length),
              length >= schema.minLength,
              'BVA'
            );
          }
        }
      }

      if (operation.security?.length !== 0) {
        add(
          endpoint,
          method,
          'cookie',
          'connect.sid',
          'missing-session',
          null,
          false,
          'EP',
          { omit: true }
        );
      }
    }
  }

  const policy = spec['x-sqe-policy'];

  for (const key of ['remainingAllowance', 'leaveTypeLimit']) {
    for (const delta of [-policy.dayStep, 0, policy.dayStep]) {
      add(
        '/calendar/bookleave/',
        'post',
        'policy',
        key,
        `limit-${delta}`,
        policy[key] + delta,
        delta <= 0,
        'BVA',
        {
          configuredLimit: policy[key],
          unit: 'deducted-working-days'
        }
      );
    }
  }

  return {
    specVersion: spec.info.version,
    policy,
    cases
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const input = path.resolve(
    process.argv[2] || path.join(root, 'openapi/leave-management.yaml')
  );
  const output = path.resolve(
    process.argv[3] || path.join(root, 'tests/team/generated/api-cases.json')
  );
  const data = generate(parse(fs.readFileSync(input, 'utf8')));

  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(data, null, 2) + '\n');
  console.log(`${data.cases.length} cases generated from ${input} -> ${output}`);
}
