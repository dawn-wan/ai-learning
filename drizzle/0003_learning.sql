CREATE TABLE "goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"syllabus_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"spec" jsonb NOT NULL,
	"exam_date" date,
	"target_score" double precision,
	"daily_minutes" integer NOT NULL,
	"status" text DEFAULT 'building' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "knowledge_points" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"syllabus_id" uuid NOT NULL,
	"parent_id" uuid,
	"level" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"requirement" text DEFAULT '' NOT NULL,
	"importance" integer DEFAULT 3 NOT NULL,
	"weight" double precision DEFAULT 0 NOT NULL,
	"est_minutes" integer DEFAULT 20 NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'ai_unverified' NOT NULL,
	"source_quote" text
);
--> statement-breakpoint
CREATE TABLE "kp_edges" (
	"syllabus_id" uuid NOT NULL,
	"from_kp_id" uuid NOT NULL,
	"to_kp_id" uuid NOT NULL,
	"confidence" double precision NOT NULL,
	CONSTRAINT "kp_edges_from_kp_id_to_kp_id_pk" PRIMARY KEY("from_kp_id","to_kp_id")
);
--> statement-breakpoint
CREATE TABLE "lesson_kps" (
	"lesson_id" uuid NOT NULL,
	"kp_id" uuid NOT NULL,
	CONSTRAINT "lesson_kps_lesson_id_kp_id_pk" PRIMARY KEY("lesson_id","kp_id")
);
--> statement-breakpoint
CREATE TABLE "lessons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"goal_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"blocks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"prompt_version" integer,
	"sort" integer DEFAULT 0 NOT NULL,
	"est_minutes" integer DEFAULT 20 NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "syllabi" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"subject" text NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'building' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_syllabus_id_syllabi_id_fk" FOREIGN KEY ("syllabus_id") REFERENCES "public"."syllabi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_points" ADD CONSTRAINT "knowledge_points_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_points" ADD CONSTRAINT "knowledge_points_syllabus_id_syllabi_id_fk" FOREIGN KEY ("syllabus_id") REFERENCES "public"."syllabi"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_points" ADD CONSTRAINT "knowledge_points_parent_id_knowledge_points_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."knowledge_points"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kp_edges" ADD CONSTRAINT "kp_edges_syllabus_id_syllabi_id_fk" FOREIGN KEY ("syllabus_id") REFERENCES "public"."syllabi"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kp_edges" ADD CONSTRAINT "kp_edges_from_kp_id_knowledge_points_id_fk" FOREIGN KEY ("from_kp_id") REFERENCES "public"."knowledge_points"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kp_edges" ADD CONSTRAINT "kp_edges_to_kp_id_knowledge_points_id_fk" FOREIGN KEY ("to_kp_id") REFERENCES "public"."knowledge_points"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_kps" ADD CONSTRAINT "lesson_kps_lesson_id_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."lessons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_kps" ADD CONSTRAINT "lesson_kps_kp_id_knowledge_points_id_fk" FOREIGN KEY ("kp_id") REFERENCES "public"."knowledge_points"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabi" ADD CONSTRAINT "syllabi_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goals_user" ON "goals" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "knowledge_points_syllabus" ON "knowledge_points" USING btree ("syllabus_id","parent_id","sort");--> statement-breakpoint
CREATE INDEX "kp_edges_syllabus" ON "kp_edges" USING btree ("syllabus_id");--> statement-breakpoint
CREATE INDEX "lesson_kps_kp" ON "lesson_kps" USING btree ("kp_id");--> statement-breakpoint
CREATE INDEX "lessons_goal" ON "lessons" USING btree ("goal_id","sort");