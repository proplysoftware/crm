import { defineRule } from "@oxlint/plugins"
import type { ESTree, SourceCode } from "@oxlint/plugins"

type Parameter = ESTree.ParamPattern
type ParameterOwner =
  | ESTree.ArrowFunctionExpression
  | ESTree.Function
  | ESTree.TSCallSignatureDeclaration
  | ESTree.TSConstructSignatureDeclaration
  | ESTree.TSConstructorType
  | ESTree.TSFunctionType
  | ESTree.TSMethodSignature

function parameterAnnotation(parameter: Parameter): ESTree.TSTypeAnnotation | null | undefined {
  if (parameter.type === "TSParameterProperty") {
    return parameterAnnotation(parameter.parameter)
  }
  if (parameter.type === "RestElement") {
    return parameter.typeAnnotation ?? parameterAnnotation(parameter.argument)
  }
  if (parameter.type === "AssignmentPattern") {
    return parameter.typeAnnotation ?? parameter.left.typeAnnotation
  }
  return parameter.typeAnnotation
}

function parameterName(parameter: Parameter, sourceCode: SourceCode): string {
  return parameter.type === "Identifier"
    ? parameter.name
    : sourceCode.getText(parameter).replace(/\s*:\s*object\s*$/u, "")
}

export const noObjectParametersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow object function parameters; inputs must use an owner-provided type and be parsed at their boundary.",
    },
    messages: {
      objectParameter:
        "Parameter `{{parameter}}` accepts the broad `object` type. Use the expected owner type or decode the external input at its boundary.",
    },
  },
  create(context) {
    const aliases = new Map<string, ESTree.TSType>()

    const inScopeTypeParameters = (node: ESTree.Node): ReadonlySet<string> => {
      const names = new Set<string>()
      let current: ESTree.Node | null = node
      while (current !== null && current.type !== "Program") {
        if (
          "typeParameters" in current &&
          current.typeParameters?.type === "TSTypeParameterDeclaration"
        ) {
          for (const param of current.typeParameters.params) {
            names.add(param.name.name)
          }
        }
        current = current.parent
      }
      return names
    }

    const resolvesToObject = (
      type: ESTree.TSType,
      shadowed: ReadonlySet<string>,
      visited = new Set<string>(),
    ): boolean => {
      if (type.type === "TSObjectKeyword") return true
      if (type.type === "TSParenthesizedType") {
        return resolvesToObject(type.typeAnnotation, shadowed, visited)
      }
      if (type.type === "TSUnionType") {
        return type.types.some((member) => resolvesToObject(member, shadowed, visited))
      }
      if (
        type.type !== "TSTypeReference" ||
        type.typeName.type !== "Identifier" ||
        (type.typeArguments !== null &&
          type.typeArguments !== undefined &&
          type.typeArguments.params.length > 0) ||
        shadowed.has(type.typeName.name) ||
        visited.has(type.typeName.name)
      ) {
        return false
      }
      const alias = aliases.get(type.typeName.name)
      if (alias === undefined) return false
      const nextVisited = new Set(visited)
      nextVisited.add(type.typeName.name)
      return resolvesToObject(alias, shadowed, nextVisited)
    }

    const checkParameters = (node: ParameterOwner) => {
      const shadowed = inScopeTypeParameters(node)
      for (const parameter of node.params) {
        const annotation = parameterAnnotation(parameter)
        if (annotation === null || annotation === undefined) continue
        if (!resolvesToObject(annotation.typeAnnotation, shadowed)) continue
        context.report({
          node: annotation.typeAnnotation,
          messageId: "objectParameter",
          data: { parameter: parameterName(parameter, context.sourceCode) },
        })
      }
    }

    return {
      Program(node) {
        for (const statement of node.body) {
          const declaration =
            statement.type === "ExportNamedDeclaration" ? statement.declaration : statement
          if (
            declaration?.type === "TSTypeAliasDeclaration" &&
            (declaration.typeParameters === null || declaration.typeParameters === undefined)
          ) {
            aliases.set(declaration.id.name, declaration.typeAnnotation)
          }
        }
      },
      ArrowFunctionExpression: checkParameters,
      FunctionDeclaration: checkParameters,
      FunctionExpression: checkParameters,
      TSCallSignatureDeclaration: checkParameters,
      TSConstructSignatureDeclaration: checkParameters,
      TSConstructorType: checkParameters,
      TSDeclareFunction: checkParameters,
      TSEmptyBodyFunctionExpression: checkParameters,
      TSFunctionType: checkParameters,
      TSMethodSignature: checkParameters,
    }
  },
})
