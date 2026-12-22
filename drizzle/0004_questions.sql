CREATE TABLE "question_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"syllabus_id" uuid NOT NULL,
	"kp_id" uuid NOT NULL,
	"type" text NOT NULL,
	"difficulty" integer NOT NULL,
	"requested" integer NOT NULL,
	"generated" integer DEFAULT 0 NOT NULL,
	"rejected_format" integer DEFAULT 0 NOT NULL,
	"rejected_duplicate" integer DEFAULT 0 NOT NULL,
	"rejected_answer" integer DEFAULT 0 NOT NULL,
	"doubtful" integer DEFAULT 0 NOT NULL,
	"verified" integer DEFAULT 0 NOT NULL,
	"rejects" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_kps" (
	"question_id" uuid NOT NULL,
	"kp_id" uuid NOT NULL,
	"is_primary" boolean NOT NULL,
	CONSTRAINT "question_kps_question_id_kp_id_pk" PRIMARY KEY("question_id","kp_id")
);
--> statement-breakpoint
CREATE TABLE "questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"syllabus_id" uuid NOT NULL,
	"type" text NOT NULL,
	"stem" text NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"answer" jsonb NOT NULL,
	"steps" jsonb NOT NULL,
	"hints" jsonb NOT NULL,
	"rubric" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"max_score" double precision NOT NULL,
	"difficulty" integer NOT NULL,
	"est_seconds" integer NOT NULL,
	"verify_status" text NOT NULL,
	"variant_of" uuid,
	"variant_level" text,
	"embedding" real[],
	"embedding_model_id" uuid,
	"prompt_version" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "question_batches" ADD CONSTRAINT "question_batches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_batches" ADD CONSTRAINT "question_batches_syllabus_id_syllabi_id_fk" FOREIGN KEY ("syllabus_id") REFERENCES "public"."syllabi"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_batches" ADD CONSTRAINT "question_batches_kp_id_knowledge_points_id_fk" FOREIGN KEY ("kp_id") REFERENCES "public"."knowledge_points"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_kps" ADD CONSTRAINT "question_kps_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_kps" ADD CONSTRAINT "question_kps_kp_id_knowledge_points_id_fk" FOREIGN KEY ("kp_id") REFERENCES "public"."knowledge_points"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_syllabus_id_syllabi_id_fk" FOREIGN KEY ("syllabus_id") REFERENCES "public"."syllabi"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_variant_of_questions_id_fk" FOREIGN KEY ("variant_of") REFERENCES "public"."questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "question_batches_syllabus" ON "question_batches" USING btree ("syllabus_id","created_at");--> statement-breakpoint
CREATE INDEX "question_kps_kp" ON "question_kps" USING btree ("kp_id","question_id");--> statement-breakpoint
CREATE INDEX "questions_syllabus" ON "questions" USING btree ("syllabus_id","verify_status");--> statement-breakpoint
CREATE INDEX "questions_variant" ON "questions" USING btree ("variant_of","variant_level");