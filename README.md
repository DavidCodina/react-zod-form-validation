# About This Project

Form implementations through Radix are problematic because the library is legacy. Base UI, on the other hand, leans too heavily on the Constraint Validation API, which leads to some strange behavior. TanStack Form is great, but it's not exactly quick and easy.

I was really impressed by the simplicity of [Nuxt UI's UForm](https://ui.nuxt.com/docs/components/form) component in conjunction with its other form fields. More specifically, one can pass a Zod schema right into the `<UForm>` and the validation behavior then occurs on blur, on change (after blur) and on submit. It just works!

This demo seeks to loosely emulate Nuxt UI's form solution, but in React. It's currently just a proof of concept, but I hope to use it in production as my go-to form system.
