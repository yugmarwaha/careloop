import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      // Notes, page text, quotes and the model's sentences are untrusted, and the app
      // never needs HTML from them, so nothing may render a string as HTML
      // (docs/specs/ai-safety.md, Human control; decision raggarwal24/011).
      'no-restricted-syntax': [
        'error',
        ...[
          "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          'MemberExpression[property.name=/^(innerHTML|outerHTML)$/]',
          "CallExpression[callee.property.name='insertAdjacentHTML']",
        ].map((selector) => ({
          selector,
          message: 'Render text as text: CareLoop shows no HTML from people, files or the model.',
        })),
        // A bare select resizes with its choice (components/Select.tsx).
        {
          selector: "JSXOpeningElement[name.name='select']",
          message: 'Use <Select> (components/Select.tsx), not a bare select.',
        },
        // The browser's calendar cannot follow the theme or language.
        {
          selector: "JSXOpeningElement[name.name='input'] > JSXAttribute[name.name='type'] Literal[value=/^(date|datetime-local|month|week|time)$/]",
          message: 'Use <DateInput> (components/DateInput.tsx), not a bare date input.',
        },
      ],
    },
  },
)
