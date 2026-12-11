import { definePlugin } from "@oxlint/plugins"

import { noBulletSeparatorsRule } from "./rules/no-bullet-separators.ts"
import { noChainedTypeAssertionsRule } from "./rules/no-chained-type-assertions.ts"
import { noObjectParametersRule } from "./rules/no-object-parameters.ts"
import { noUnknownTypeAliasesRule } from "./rules/no-unknown-type-aliases.ts"
import { noUnsafeDictionaryTypeRule } from "./rules/no-unsafe-dictionary-type.ts"
import { noWidenThenAssertRule } from "./rules/no-widen-then-assert.ts"

const antiSlopPlugin = definePlugin({
  meta: { name: "anti-slop" },
  rules: {
    "no-bullet-separators": noBulletSeparatorsRule,
    "no-chained-type-assertions": noChainedTypeAssertionsRule,
    "no-object-parameters": noObjectParametersRule,
    "no-unknown-type-aliases": noUnknownTypeAliasesRule,
    "no-unsafe-dictionary-type": noUnsafeDictionaryTypeRule,
    "no-widen-then-assert": noWidenThenAssertRule,
  },
})

export default antiSlopPlugin
