import { useState as useLocalState } from "react"

export function useCounter(start: number) {
  const [value, setValue] = useLocalState(start)
  return value
}

export function Parent() {
  const count = useCounter(0)
  function Nested() {
    return <span>{count}</span>
  }
  return <div><Nested /></div>
}
