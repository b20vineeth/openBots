import type { User } from "./user"

export interface Store {
  get(id: string): User | undefined
}

export type Kind = "a" | "b"

export class MemoryStore implements Store {
  private readonly items: User[] = []

  get(id: string) {
    return this.items[0]
  }
}
