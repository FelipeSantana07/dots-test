import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { z, type ZodType } from 'zod';

// O tipo SchemaObject nao e exportado publicamente pelo @nestjs/swagger
type SwaggerSchema = NonNullable<
  Extract<Parameters<typeof ApiBody>[0], { schema?: unknown }>['schema']
>;

interface JsonSchemaObject {
  properties?: Record<string, unknown>;
  required?: string[];
}

/** Converte um schema Zod em JSON Schema (formato de ENTRADA) para o Swagger. */
export function toOpenApiSchema(schema: ZodType) {
  return z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
}

/** Documenta o body a partir do MESMO schema que valida: doc e validacao nao divergem. */
export const ApiZodBody = (schema: ZodType) =>
  ApiBody({ schema: toOpenApiSchema(schema) as SwaggerSchema });

/** Documenta cada campo da query string a partir do schema Zod. */
export function ApiZodQuery(schema: ZodType) {
  const json = toOpenApiSchema(schema) as JsonSchemaObject;
  const required = new Set(json.required ?? []);
  return applyDecorators(
    ...Object.entries(json.properties ?? {}).map(([name, prop]) =>
      ApiQuery({
        name,
        required: required.has(name),
        schema: prop as SwaggerSchema,
      }),
    ),
  );
}
