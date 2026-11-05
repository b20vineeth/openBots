import { useState } from "react"

interface UserCardProps {
  name: string
}

export const UserCard = ({ name }: UserCardProps) => {
  const [active, setActive] = useState(false)

  return <div>{name}</div>
}
