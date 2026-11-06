import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { CodeParser } from "@openbots/core/parser/code"

const parse = (filePath: string, content: string) => Effect.runPromise(CodeParser.parseFile({ filePath, content }))

const symbol = (parsed: Awaited<ReturnType<typeof parse>>, name: string) =>
  parsed.symbols.find((item) => item.name === name)

describe("framework extraction", () => {
  test("unwraps memo, forwardRef, and higher-order component calls", async () => {
    const parsed = await parse(
      "Button.tsx",
      `import { forwardRef, memo } from "react"

export const Button = memo(
  forwardRef((props: ButtonProps, ref) => <button ref={ref}>{props.label}</button>),
)

export const Panel = withAuth(() => <section />)
`,
    )
    expect(symbol(parsed, "Button")?.kind).toBe("component")
    expect(symbol(parsed, "Button")?.framework).toMatchObject({
      framework: "react",
      role: "component",
      component: "arrow",
      props: ["ButtonProps"],
    })
    expect(symbol(parsed, "Panel")?.kind).toBe("component")
    expect(symbol(parsed, "Panel")?.framework).toMatchObject({ framework: "react", component: "arrow" })
  })

  test("records context providers and consumers", async () => {
    const parsed = await parse(
      "Shell.tsx",
      `import { useContext } from "react"

export function Shell() {
  const theme = useContext(ThemeContext)
  return (
    <ThemeContext.Provider value={theme}>
      <Child />
    </ThemeContext.Provider>
  )
}
`,
    )
    expect(symbol(parsed, "Shell")?.framework).toMatchObject({
      framework: "react",
      role: "component",
      provider: true,
      consumer: true,
      hooks: ["useContext"],
    })
  })

  test("resolves Spring route constants and composed annotations declared in the file", async () => {
    const parsed = await parse(
      "UserController.java",
      `package com.example;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@RestController
public @interface ApiController {}

@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@GetMapping("/composed")
public @interface ApiGet {}

@ApiController
@RequestMapping(Api.API)
public class UserController {
  static final String ITEMS = "/items";

  @GetMapping(ITEMS)
  public String list() {
    return "";
  }

  @ApiGet
  public String composed() {
    return "";
  }
}

class Api {
  static final String API = "/api";
}
`,
    )
    const controller = symbol(parsed, "UserController")
    expect(controller?.framework).toMatchObject({
      framework: "spring-boot",
      role: "rest-controller",
      mappings: ["/api"],
      mappingsResolved: true,
    })
    const list = symbol(parsed, "list")?.framework
    expect(list?.framework).toBe("spring-boot")
    if (list?.framework !== "spring-boot") throw new Error("list is not a Spring handler")
    expect(list.endpoints).toEqual([{ annotation: "GetMapping", httpMethod: "GET", path: "/api/items", resolved: true }])

    const composed = symbol(parsed, "composed")?.framework
    expect(composed?.framework).toBe("spring-boot")
    if (composed?.framework !== "spring-boot") throw new Error("composed is not a Spring handler")
    expect(composed.endpoints).toEqual([{ annotation: "ApiGet", httpMethod: "GET", path: "/api/composed", resolved: true }])
  })

  test("records statically identifiable WebFlux functional routes", async () => {
    const parsed = await parse(
      "Routes.java",
      `package com.example;

import static org.springframework.web.reactive.function.server.RouterFunctions.route;

public class Routes {
  public Object routes() {
    return route().GET("/hello", request -> "ok").build();
  }
}
`,
    )
    const routes = symbol(parsed, "routes")?.framework
    expect(routes?.framework).toBe("spring-boot")
    if (routes?.framework !== "spring-boot") throw new Error("routes is not a Spring handler")
    expect(routes.endpoints).toEqual([
      { annotation: "RouterFunction", httpMethod: "GET", path: "/hello", resolved: true },
    ])
  })
})
