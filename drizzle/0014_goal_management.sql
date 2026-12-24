CREATE TABLE "goal_operation_days" (
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"used" integer NOT NULL,
	CONSTRAINT "goal_operation_days_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
CREATE TABLE "goal_outline_drafts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"revision" uuid NOT NULL,
	"spec" jsonb NOT NULL,
	"modules" jsonb NOT NULL,
	"goal_id" uuid,
	"job_id" uuid
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "max_goals" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "daily_goal_operations" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "goal_operation_days" ADD CONSTRAINT "goal_operation_days_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_outline_drafts" ADD CONSTRAINT "goal_outline_drafts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_outline_drafts" ADD CONSTRAINT "goal_outline_drafts_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_outline_drafts" ADD CONSTRAINT "goal_outline_drafts_job_id_generation_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."generation_jobs"("id") ON DELETE cascade ON UPDATE no action;