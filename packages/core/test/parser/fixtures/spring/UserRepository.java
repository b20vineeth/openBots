import org.springframework.stereotype.Repository;

@Repository
public interface UserRepository {
  User find(Long id);
}
