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
            "node/prefer-global/buffer": "off",
        },
    },
)
