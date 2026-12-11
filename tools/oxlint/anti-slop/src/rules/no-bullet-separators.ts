import { defineRule } from "@oxlint/plugins"

const BULLET_SEPARATOR_PATTERN = /[\u00b7\u2022\u2219]/

export const noBulletSeparatorsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow middot and bullet characters used as inline separators between values in UI strings and JSX.",
    },
    messages: {
      bulletSeparator:
        "Do not join values with middot or bullet separators. Render separate elements with layout spacing, badges, labels, or columns instead.",
    },
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === "string" && BULLET_SEPARATOR_PATTERN.test(node.value)) {
          context.report({ node, messageId: "bulletSeparator" })
        }
      },
      TemplateElement(node) {
        if (BULLET_SEPARATOR_PATTERN.test(node.value.raw)) {
          context.report({ node, messageId: "bulletSeparator" })
        }
      },
      JSXText(node) {
        if (BULLET_SEPARATOR_PATTERN.test(node.value)) {
          context.report({ node, messageId: "bulletSeparator" })
        }
      },
    }
  },
})
