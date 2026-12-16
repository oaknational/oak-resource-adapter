import { createDevLessonRoute } from "@/oak-material/dev-route";
import { getDevLessonMaterial } from "@/oak-material/dev-service";

export const { OPTIONS, POST } = createDevLessonRoute(getDevLessonMaterial);
