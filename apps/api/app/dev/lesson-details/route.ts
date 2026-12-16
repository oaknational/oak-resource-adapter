import { createDevLessonRoute } from "@/oak-material/dev-route";
import { getDevLessonDetails } from "@/oak-material/dev-service";

export const { OPTIONS, POST } = createDevLessonRoute(getDevLessonDetails);
