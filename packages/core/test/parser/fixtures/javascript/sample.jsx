import { useEffect } from "react"
import { helper } from "./helper"

export function format(value) {
  return helper(value)
}

export const Card = ({ title }) => {
  useEffect(() => {}, [])
  return <section>{title}</section>
}

export const MAX_ITEMS = 10

function handleSave() {
  return format("x")
}
