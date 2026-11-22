package com.acme.users;

interface UserRepository {
  @Query("select u from User u where u.status = :status")
  List<User> findActive(@Param("status") String status);

  @Query(value = "select * from users where email = ?1", nativeQuery = true)
  User findByEmail(String email);
}
