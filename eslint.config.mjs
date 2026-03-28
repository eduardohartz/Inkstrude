import antfu from "@antfu/eslint-config"

export default antfu(
    {
        stylistic: {
            quotes: "double",
            indent: 4,
        },
    },
    {
        rules: {
            "style/max-statements-per-line": "off",
            "no-cond-assign": "off",
        },
    },
)
