import { createComponent, createContext, createMemo, Show, useContext, type ParentProps, type Accessor } from "solid-js"

export function createSimpleContext<T, Props extends Record<string, any>>(
  input: {
    name: string
    init: ((input: Props) => T) | (() => T)
  } & (T extends { ready: unknown } ? { gate: boolean } : { gate?: boolean }),
) {
  const ctx = createContext<T>()

  // Children stay a getter on the Provider's props so they mount inside the context it establishes. JSX here
  // would let the surrounding compiler call them while this provider body is still running, which mounts a
  // consumer outside the context it is about to provide.
  const provider = (value: T, props: ParentProps<Props>) =>
    createComponent(ctx.Provider, {
      value,
      get children() {
        return props.children
      },
    })

  return {
    provider: (props: ParentProps<Props>) => {
      const init = input.init(props)
      const gate = input.gate ?? true

      if (!gate) return provider(init, props)

      // Access init.ready inside the memo to make it reactive for getter properties
      const isReady = createMemo(() => {
        // SAFETY: the input union only allows a gate on a value that carries ready, so reading it here is sound.
        const ready = (init as T & { ready?: Accessor<boolean> | boolean }).ready

        return ready === undefined || (ready instanceof Function ? ready() : ready)
      })

      // keyed keeps the children a function, so they mount only once this provider is ready.
      return createComponent(Show, {
        when: isReady(),
        keyed: true,
        children: () => provider(init, props),
      })
    },
    use() {
      const value = useContext(ctx)

      if (!value) throw new Error(`${input.name} context must be used within a context provider`)

      return value
    },
    /** Reads the context without failing outside a provider, for hosts that mount a surface only sometimes. */
    peek() {
      return useContext(ctx)
    },
  }
}
