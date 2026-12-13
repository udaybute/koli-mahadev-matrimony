import { z, type ZodType } from 'zod';
import { API_PREFIX } from '@kmm/constants';
import { errorEnvelopeSchema } from './errors.js';
import { routes, type RouteDefinition } from './routes.js';

type Json = Record<string, unknown>;

function jsonSchema(schema: ZodType): Json {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    io: 'output',
  }) as Json;
  return rest;
}

const ERROR_REF = { $ref: '#/components/schemas/ErrorEnvelope' };
const content = (schema: Json): Json => ({ 'application/json': { schema } });

function operation(route: RouteDefinition): Json {
  const responses: Json = {};
  for (const [status, schema] of Object.entries(route.responses)) {
    const payload = jsonSchema(schema);
    responses[status] = {
      description: status === '200' ? 'Success' : 'Response',
      content: content(
        route.bare
          ? payload
          : { type: 'object', properties: { data: payload }, required: ['data'] },
      ),
    };
  }
  for (const status of ['422', '429', '500']) {
    responses[status] ??= { description: 'Error', content: content(ERROR_REF) };
  }
  const parameters: Json[] = [
    ...[...route.path.matchAll(/\{(\w+)\}/g)].map((m) => ({
      name: m[1],
      in: 'path',
      required: true,
      schema: { type: 'string' },
    })),
  ];
  return {
    operationId: route.operationId,
    summary: route.summary,
    tags: [route.tag],
    ...(parameters.length ? { parameters } : {}),
    // CSRF is a security requirement, not a parameter callers pass: the client adds the header.
    ...(route.csrf ? { security: [{ csrfToken: [] }] } : {}),
    ...(route.body
      ? { requestBody: { required: true, content: content(jsonSchema(route.body)) } }
      : {}),
    responses,
    ...(route.errors ? { 'x-error-codes': route.errors } : {}),
  };
}

/** Builds the OpenAPI 3.1 document from the Zod contract registry. Deterministic output. */
export function buildOpenApiDocument(): Json {
  const paths: Record<string, Json> = {};
  for (const route of routes) {
    const path = route.bare ? route.path : `/${API_PREFIX}${route.path}`;
    paths[path] = { ...(paths[path] ?? {}), [route.method]: operation(route) };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Koli Mahadev Matrimony API', version: '0.0.0' },
    paths,
    components: {
      schemas: { ErrorEnvelope: jsonSchema(errorEnvelopeSchema) },
      securitySchemes: {
        csrfToken: {
          type: 'apiKey',
          in: 'header',
          name: 'X-CSRF-Token',
          description:
            'The csrfToken from GET /me/session. Required on every POST, PUT, PATCH and DELETE that uses the login cookie.',
        },
      },
    },
  };
}
