package sample

import (
  "fmt"
  "strings"
)

type Greeter struct {
  Name string
}

type Reader interface {
  Read() error
}

func (g Greeter) Greet() string {
  return strings.ToUpper(g.Name)
}

func main() {
  fmt.Println()
}
