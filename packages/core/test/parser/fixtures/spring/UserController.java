package com.acme.web;

import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/users")
public class UserController {
  private final UserService service;

  public UserController(UserService service) {
    this.service = service;
  }

  @GetMapping("/{id}")
  public User get(Long id) {
    return service.find(id);
  }

  @RequestMapping(value = "/search", method = { RequestMethod.GET, RequestMethod.POST })
  public String search(String q) {
    return q;
  }

  @GetMapping(Paths.USERS)
  public String unresolved() {
    return "";
  }

  @Transactional
  @PostMapping("/create")
  public void create() {}

  @GetMapping(path = "/alias")
  public String alias() {
    return "";
  }
}
