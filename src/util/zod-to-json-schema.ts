import type { z } from "zod";

type JsonSchema = Record<string, unknown>;

export function zodToJsonSchema(schema: z.ZodTypeAny): JsonSchema {
  const def = (schema as unknown as { _def: { typeName: string } })._def;
  const typeName = def.typeName;

  switch (typeName) {
    case "ZodString": {
      const out: JsonSchema = { type: "string" };
      const checks = (def as unknown as { checks?: Array<Record<string, unknown>> }).checks ?? [];
      for (const c of checks) {
        if (c["kind"] === "min") out["minLength"] = c["value"] as number;
        if (c["kind"] === "max") out["maxLength"] = c["value"] as number;
        if (c["kind"] === "url") out["format"] = "uri";
        if (c["kind"] === "uuid") out["format"] = "uuid";
        if (c["kind"] === "length") {
          out["minLength"] = c["value"] as number;
          out["maxLength"] = c["value"] as number;
        }
      }
      return out;
    }
    case "ZodNumber": {
      const out: JsonSchema = { type: "number" };
      const checks = (def as unknown as { checks?: Array<Record<string, unknown>> }).checks ?? [];
      for (const c of checks) {
        if (c["kind"] === "int") out["type"] = "integer";
        if (c["kind"] === "min") {
          // Draft 2020-12: exclusiveMinimum is the bound value itself, not a boolean paired with `minimum`.
          if (c["inclusive"] === false) out["exclusiveMinimum"] = c["value"] as number;
          else out["minimum"] = c["value"] as number;
        }
        if (c["kind"] === "max") {
          if (c["inclusive"] === false) out["exclusiveMaximum"] = c["value"] as number;
          else out["maximum"] = c["value"] as number;
        }
      }
      return out;
    }
    case "ZodBoolean":
      return { type: "boolean" };
    case "ZodLiteral": {
      const value = (def as unknown as { value: unknown }).value;
      return { const: value };
    }
    case "ZodEnum": {
      const values = (def as unknown as { values: readonly string[] }).values;
      return { type: "string", enum: [...values] };
    }
    case "ZodArray": {
      const inner = (def as unknown as { type: z.ZodTypeAny }).type;
      return { type: "array", items: zodToJsonSchema(inner) };
    }
    case "ZodObject": {
      const shape = (schema as unknown as { shape: Record<string, z.ZodTypeAny> }).shape;
      const properties: Record<string, JsonSchema> = {};
      const required: string[] = [];
      for (const key of Object.keys(shape)) {
        const child = shape[key]!;
        properties[key] = zodToJsonSchema(child);
        if (!isOptional(child)) required.push(key);
      }
      const out: JsonSchema = { type: "object", properties };
      if (required.length > 0) out["required"] = required;
      return out;
    }
    case "ZodOptional":
    case "ZodNullable":
    case "ZodDefault":
    case "ZodEffects": {
      const inner =
        (def as unknown as { innerType?: z.ZodTypeAny; schema?: z.ZodTypeAny }).innerType ??
        (def as unknown as { schema?: z.ZodTypeAny }).schema;
      if (!inner) return {};
      return zodToJsonSchema(inner);
    }
    case "ZodUnion":
    case "ZodDiscriminatedUnion": {
      const options =
        (def as unknown as { options?: z.ZodTypeAny[] }).options ??
        Array.from(
          ((def as unknown as { optionsMap?: Map<string, z.ZodTypeAny> }).optionsMap ?? new Map()).values(),
        );
      return { anyOf: options.map(zodToJsonSchema) };
    }
    case "ZodRecord": {
      const value = (def as unknown as { valueType: z.ZodTypeAny }).valueType;
      return { type: "object", additionalProperties: zodToJsonSchema(value) };
    }
    case "ZodAny":
    case "ZodUnknown":
      return {};
    default:
      return {};
  }
}

function isOptional(schema: z.ZodTypeAny): boolean {
  const def = (schema as unknown as { _def: { typeName: string; innerType?: z.ZodTypeAny } })._def;
  if (def.typeName === "ZodOptional" || def.typeName === "ZodDefault" || def.typeName === "ZodNullable") return true;
  if (def.typeName === "ZodEffects" && def.innerType) return isOptional(def.innerType);
  return false;
}
