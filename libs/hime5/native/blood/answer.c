#include <stddef.h>
#include <stdint.h>

typedef void (*hime5_receive)(void *target, const uint8_t *bytes, size_t length);

struct hime5_receiver {
  hime5_receive receive;
  void *target;
};

void hime5_answer(uint64_t receiver, const uint8_t *bytes, size_t length) {
  const struct hime5_receiver *to = (const struct hime5_receiver *)(uintptr_t)receiver;
  to->receive(to->target, bytes, length);
}
