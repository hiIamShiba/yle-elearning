export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      answer_keys: {
        Row: {
          answer: NonNullable<Json>
          created_at: string
          exercise_item_id: string
          id: string
          scoring_config: Json | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answer: NonNullable<Json>
          created_at?: string
          exercise_item_id: string
          id?: string
          scoring_config?: Json | null
          updated_at?: string
        }
        Update: {
          answer?: NonNullable<Json>
          created_at?: string
          exercise_item_id?: string
          id?: string
          scoring_config?: Json | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "answer_keys_exercise_item_id_fkey"
            columns: ["exercise_item_id"]
            isOneToOne: true
            referencedRelation: "exercise_items"
            referencedColumns: ["id"]
          },
        ]
      }
      attempt_answers: {
        Row: {
          answered_at: string
          attempt_id: string
          exercise_item_id: string
          feedback: Json | null
          id: string
          is_correct: boolean | null
          response: NonNullable<Json>
          score: number | null
        }
        ComputedFields: never
        Insert: {
          answered_at?: string
          attempt_id: string
          exercise_item_id: string
          feedback?: Json | null
          id?: string
          is_correct?: boolean | null
          response: NonNullable<Json>
          score?: number | null
        }
        Update: {
          answered_at?: string
          attempt_id?: string
          exercise_item_id?: string
          feedback?: Json | null
          id?: string
          is_correct?: boolean | null
          response?: NonNullable<Json>
          score?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "attempt_answers_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attempt_answers_exercise_item_id_fkey"
            columns: ["exercise_item_id"]
            isOneToOne: false
            referencedRelation: "exercise_items"
            referencedColumns: ["id"]
          },
        ]
      }
      attempt_item_reviews: {
        Row: {
          attempt_id: string
          created_at: string
          exercise_item_id: string
          feedback: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          attempt_id: string
          created_at?: string
          exercise_item_id: string
          feedback: NonNullable<Json>
        }
        Update: {
          attempt_id?: string
          created_at?: string
          exercise_item_id?: string
          feedback?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "attempt_item_reviews_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attempt_item_reviews_exercise_item_id_fkey"
            columns: ["exercise_item_id"]
            isOneToOne: false
            referencedRelation: "exercise_items"
            referencedColumns: ["id"]
          },
        ]
      }
      attempts: {
        Row: {
          assignment_id: string | null
          completion_evidence: Json | null
          course_id: string | null
          exercise_id: string
          exercise_version: number
          expires_at: string | null
          finalization_reason: string | null
          id: string
          is_completed: boolean
          max_score: number | null
          metadata: Json | null
          review_unlocked: boolean
          score: number | null
          started_at: string
          submitted_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id?: string | null
          completion_evidence?: Json | null
          course_id?: string | null
          exercise_id: string
          exercise_version?: number
          expires_at?: string | null
          finalization_reason?: string | null
          id?: string
          is_completed?: boolean
          max_score?: number | null
          metadata?: Json | null
          review_unlocked?: boolean
          score?: number | null
          started_at?: string
          submitted_at?: string | null
          user_id: string
        }
        Update: {
          assignment_id?: string | null
          completion_evidence?: Json | null
          course_id?: string | null
          exercise_id?: string
          exercise_version?: number
          expires_at?: string | null
          finalization_reason?: string | null
          id?: string
          is_completed?: boolean
          max_score?: number | null
          metadata?: Json | null
          review_unlocked?: boolean
          score?: number | null
          started_at?: string
          submitted_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attempts_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "classroom_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attempts_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attempts_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_assignments: {
        Row: {
          created_at: string
          exercise_id: string
          group_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exercise_id: string
          group_id: string
          id?: string
        }
        Update: {
          created_at?: string
          exercise_id?: string
          group_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_assignments_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_assignments_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "classroom_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_groups: {
        Row: {
          course_id: string
          created_at: string
          id: string
          name: string
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          id?: string
          name: string
          teacher_id: string
        }
        Update: {
          course_id?: string
          created_at?: string
          id?: string
          name?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_groups_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_groups_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_members: {
        Row: {
          created_at: string
          group_id: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          student_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "classroom_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_members_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      course_skills: {
        Row: {
          course_id: string
          skill_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          skill_id: string
        }
        Update: {
          course_id?: string
          skill_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_skills_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_skills_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_published: boolean
          level: string | null
          name: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_published?: boolean
          level?: string | null
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_published?: boolean
          level?: string | null
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      dictation_practice_check_receipts: {
        Row: {
          exercise_item_id: string
          feedback: NonNullable<Json>
          request_id: string
          response: NonNullable<Json>
          session_id: string
        }
        ComputedFields: never
        Insert: {
          exercise_item_id: string
          feedback: NonNullable<Json>
          request_id: string
          response: NonNullable<Json>
          session_id: string
        }
        Update: {
          exercise_item_id?: string
          feedback?: NonNullable<Json>
          request_id?: string
          response?: NonNullable<Json>
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dictation_practice_check_recei_session_id_exercise_item_id_fkey"
            columns: ["session_id", "exercise_item_id"]
            isOneToOne: false
            referencedRelation: "dictation_practice_items"
            referencedColumns: ["session_id", "exercise_item_id"]
          },
        ]
      }
      dictation_practice_items: {
        Row: {
          check_count: number
          corrected_after_replay: boolean
          draft: string
          exercise_item_id: string
          first_checked_at: string | null
          first_feedback: Json | null
          first_response: Json | null
          latest_checked_at: string | null
          latest_feedback: Json | null
          latest_response: Json | null
          position: number
          replayed_since_check: boolean
          revealed_at: string | null
          session_id: string
        }
        ComputedFields: never
        Insert: {
          check_count?: number
          corrected_after_replay?: boolean
          draft?: string
          exercise_item_id: string
          first_checked_at?: string | null
          first_feedback?: Json | null
          first_response?: Json | null
          latest_checked_at?: string | null
          latest_feedback?: Json | null
          latest_response?: Json | null
          position: number
          replayed_since_check?: boolean
          revealed_at?: string | null
          session_id: string
        }
        Update: {
          check_count?: number
          corrected_after_replay?: boolean
          draft?: string
          exercise_item_id?: string
          first_checked_at?: string | null
          first_feedback?: Json | null
          first_response?: Json | null
          latest_checked_at?: string | null
          latest_feedback?: Json | null
          latest_response?: Json | null
          position?: number
          replayed_since_check?: boolean
          revealed_at?: string | null
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dictation_practice_items_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "dictation_practice_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      dictation_practice_results: {
        Row: {
          content_revision: number
          exercise_id: string
          finished_at: string
          id: string
          session_id: string
          summary: NonNullable<Json>
          transcript_opened_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content_revision: number
          exercise_id: string
          finished_at: string
          id: string
          session_id: string
          summary: NonNullable<Json>
          transcript_opened_at?: string | null
          user_id: string
        }
        Update: {
          content_revision?: number
          exercise_id?: string
          finished_at?: string
          id?: string
          session_id?: string
          summary?: NonNullable<Json>
          transcript_opened_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dictation_practice_results_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dictation_practice_results_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: true
            referencedRelation: "dictation_practice_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dictation_practice_results_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dictation_practice_sessions: {
        Row: {
          active_item_id: string
          active_tab: string
          content_revision: number
          course_id: string
          exercise_id: string
          finished_at: string | null
          id: string
          result_id: string | null
          review_result_id: string | null
          review_summary: Json | null
          revision: number
          started_at: string
          transcript_opened_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active_item_id: string
          active_tab: string
          content_revision: number
          course_id: string
          exercise_id: string
          finished_at?: string | null
          id?: string
          result_id?: string | null
          review_result_id?: string | null
          review_summary?: Json | null
          revision?: number
          started_at?: string
          transcript_opened_at?: string | null
          user_id: string
        }
        Update: {
          active_item_id?: string
          active_tab?: string
          content_revision?: number
          course_id?: string
          exercise_id?: string
          finished_at?: string | null
          id?: string
          result_id?: string | null
          review_result_id?: string | null
          review_summary?: Json | null
          revision?: number
          started_at?: string
          transcript_opened_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dictation_practice_sessions_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dictation_practice_sessions_exercise_id_content_revision_fkey"
            columns: ["exercise_id", "content_revision"]
            isOneToOne: false
            referencedRelation: "dictation_study_revisions"
            referencedColumns: ["exercise_id", "content_revision"]
          },
          {
            foreignKeyName: "dictation_practice_sessions_result_id_fkey"
            columns: ["result_id"]
            isOneToOne: true
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dictation_practice_sessions_review_result_id_fkey"
            columns: ["review_result_id"]
            isOneToOne: false
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dictation_practice_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dictation_study_lines: {
        Row: {
          content_revision: number
          exercise_id: string
          exercise_item_id: string
          position: number
          speaker_label: string | null
          study_text: string
        }
        ComputedFields: never
        Insert: {
          content_revision: number
          exercise_id: string
          exercise_item_id: string
          position: number
          speaker_label?: string | null
          study_text: string
        }
        Update: {
          content_revision?: number
          exercise_id?: string
          exercise_item_id?: string
          position?: number
          speaker_label?: string | null
          study_text?: string
        }
        Relationships: [
          {
            foreignKeyName: "dictation_study_lines_exercise_id_content_revision_fkey"
            columns: ["exercise_id", "content_revision"]
            isOneToOne: false
            referencedRelation: "dictation_study_revisions"
            referencedColumns: ["exercise_id", "content_revision"]
          },
        ]
      }
      dictation_study_revisions: {
        Row: {
          content_revision: number
          enabled: boolean
          exercise_id: string
          published_at: string
        }
        ComputedFields: never
        Insert: {
          content_revision: number
          enabled?: boolean
          exercise_id: string
          published_at?: string
        }
        Update: {
          content_revision?: number
          enabled?: boolean
          exercise_id?: string
          published_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dictation_study_revisions_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      dictation_submission_receipts: {
        Row: {
          assignment_id: string | null
          exercise_id: string
          request: NonNullable<Json>
          result: NonNullable<Json>
          submission_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id?: string | null
          exercise_id: string
          request: NonNullable<Json>
          result: NonNullable<Json>
          submission_id: string
          user_id: string
        }
        Update: {
          assignment_id?: string | null
          exercise_id?: string
          request?: NonNullable<Json>
          result?: NonNullable<Json>
          submission_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dictation_submission_receipts_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "classroom_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dictation_submission_receipts_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dictation_submission_receipts_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: true
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dictation_submission_receipts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          course_id: string
          created_at: string
          id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          id?: string
          status?: string
          user_id: string
        }
        Update: {
          course_id?: string
          created_at?: string
          id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_completions: {
        Row: {
          completed_at: string
          course_id: string | null
          exercise_id: string
          exercise_version: number
          first_attempt_id: string
          id: string
          latest_attempt_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          course_id?: string | null
          exercise_id: string
          exercise_version: number
          first_attempt_id: string
          id?: string
          latest_attempt_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string
          course_id?: string | null
          exercise_id?: string
          exercise_version?: number
          first_attempt_id?: string
          id?: string
          latest_attempt_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercise_completions_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_completions_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_completions_first_attempt_id_fkey"
            columns: ["first_attempt_id"]
            isOneToOne: false
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_completions_latest_attempt_id_fkey"
            columns: ["latest_attempt_id"]
            isOneToOne: false
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_completions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_items: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          exercise_id: string
          id: string
          item_kind: string
          media_segment_id: string | null
          part_id: string | null
          position: number
          prompt: string | null
          source_ref: Json | null
          stable_key: string | null
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          created_at?: string
          exercise_id: string
          id?: string
          item_kind?: string
          media_segment_id?: string | null
          part_id?: string | null
          position: number
          prompt?: string | null
          source_ref?: Json | null
          stable_key?: string | null
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          exercise_id?: string
          id?: string
          item_kind?: string
          media_segment_id?: string | null
          part_id?: string | null
          position?: number
          prompt?: string | null
          source_ref?: Json | null
          stable_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exercise_items_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_items_media_segment_id_fkey"
            columns: ["media_segment_id"]
            isOneToOne: false
            referencedRelation: "media_segments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_items_part_id_fkey"
            columns: ["part_id"]
            isOneToOne: false
            referencedRelation: "exercise_parts"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_media_links: {
        Row: {
          alt_text: string | null
          created_at: string
          exercise_id: string
          exercise_item_id: string | null
          id: string
          media_asset_id: string
          part_id: string | null
          role: string
          slot_key: string
        }
        ComputedFields: never
        Insert: {
          alt_text?: string | null
          created_at?: string
          exercise_id: string
          exercise_item_id?: string | null
          id?: string
          media_asset_id: string
          part_id?: string | null
          role: string
          slot_key?: string
        }
        Update: {
          alt_text?: string | null
          created_at?: string
          exercise_id?: string
          exercise_item_id?: string | null
          id?: string
          media_asset_id?: string
          part_id?: string | null
          role?: string
          slot_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercise_media_links_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_media_links_exercise_item_id_fkey"
            columns: ["exercise_item_id"]
            isOneToOne: false
            referencedRelation: "exercise_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_media_links_media_asset_id_fkey"
            columns: ["media_asset_id"]
            isOneToOne: false
            referencedRelation: "media_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_media_links_part_id_fkey"
            columns: ["part_id"]
            isOneToOne: false
            referencedRelation: "exercise_parts"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_parts: {
        Row: {
          created_at: string
          exercise_id: string
          id: string
          instructions: string | null
          metadata: NonNullable<Json>
          part_key: string
          position: number
          stimulus: NonNullable<Json>
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exercise_id: string
          id?: string
          instructions?: string | null
          metadata?: NonNullable<Json>
          part_key: string
          position: number
          stimulus?: NonNullable<Json>
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          exercise_id?: string
          id?: string
          instructions?: string | null
          metadata?: NonNullable<Json>
          part_key?: string
          position?: number
          stimulus?: NonNullable<Json>
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercise_parts_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_reports: {
        Row: {
          acknowledged_at: string | null
          course_id: string | null
          created_at: string
          exercise_id: string
          id: string
          reason: string
          recipient_id: string
          request_key: string | null
          resolution_note: string | null
          resolved_at: string | null
          sender_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          course_id?: string | null
          created_at?: string
          exercise_id: string
          id?: string
          reason: string
          recipient_id: string
          request_key?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          sender_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          acknowledged_at?: string | null
          course_id?: string | null
          created_at?: string
          exercise_id?: string
          id?: string
          reason?: string
          recipient_id?: string
          request_key?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          sender_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercise_reports_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_reports_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_reports_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_reports_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_submission_receipts: {
        Row: {
          assignment_id: string | null
          exercise_id: string
          request: NonNullable<Json>
          result: NonNullable<Json>
          submission_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id?: string | null
          exercise_id: string
          request: NonNullable<Json>
          result: NonNullable<Json>
          submission_id: string
          user_id: string
        }
        Update: {
          assignment_id?: string | null
          exercise_id?: string
          request?: NonNullable<Json>
          result?: NonNullable<Json>
          submission_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercise_submission_receipts_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "classroom_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_submission_receipts_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_submission_receipts_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: true
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_submission_receipts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      exercises: {
        Row: {
          attribution: string | null
          content_revision: number
          content_version: string | null
          course_id: string
          created_at: string
          created_by: string | null
          difficulty: string | null
          exercise_type: string
          external_code: string | null
          id: string
          instructions: string | null
          is_published: boolean
          permission_status: string
          settings: NonNullable<Json>
          skill_id: string
          slug: string
          source_provider: string
          source_url: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attribution?: string | null
          content_revision?: number
          content_version?: string | null
          course_id: string
          created_at?: string
          created_by?: string | null
          difficulty?: string | null
          exercise_type: string
          external_code?: string | null
          id?: string
          instructions?: string | null
          is_published?: boolean
          permission_status?: string
          settings?: NonNullable<Json>
          skill_id: string
          slug: string
          source_provider?: string
          source_url?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          attribution?: string | null
          content_revision?: number
          content_version?: string | null
          course_id?: string
          created_at?: string
          created_by?: string | null
          difficulty?: string | null
          exercise_type?: string
          external_code?: string | null
          id?: string
          instructions?: string | null
          is_published?: boolean
          permission_status?: string
          settings?: NonNullable<Json>
          skill_id?: string
          slug?: string
          source_provider?: string
          source_url?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercises_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercises_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercises_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      media_assets: {
        Row: {
          asset_kind: string
          created_at: string
          created_by: string | null
          duration_ms: number | null
          id: string
          metadata: Json | null
          mime_type: string | null
          object_key: string
          provider: string
          size_bytes: number | null
          upload_state: string
        }
        ComputedFields: never
        Insert: {
          asset_kind?: string
          created_at?: string
          created_by?: string | null
          duration_ms?: number | null
          id?: string
          metadata?: Json | null
          mime_type?: string | null
          object_key: string
          provider?: string
          size_bytes?: number | null
          upload_state?: string
        }
        Update: {
          asset_kind?: string
          created_at?: string
          created_by?: string | null
          duration_ms?: number | null
          id?: string
          metadata?: Json | null
          mime_type?: string | null
          object_key?: string
          provider?: string
          size_bytes?: number | null
          upload_state?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_assets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      media_segments: {
        Row: {
          end_ms: number
          id: string
          media_asset_id: string
          metadata: Json | null
          position: number | null
          start_ms: number
        }
        ComputedFields: never
        Insert: {
          end_ms: number
          id?: string
          media_asset_id: string
          metadata?: Json | null
          position?: number | null
          start_ms: number
        }
        Update: {
          end_ms?: number
          id?: string
          media_asset_id?: string
          metadata?: Json | null
          position?: number | null
          start_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "media_segments_media_asset_id_fkey"
            columns: ["media_asset_id"]
            isOneToOne: false
            referencedRelation: "media_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          role: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          id: string
          role?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          role?: string
          updated_at?: string
        }
        Relationships: []
      }
      skills: {
        Row: {
          code: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: string
          name: string
        }
        Update: {
          code?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      study_completions: {
        Row: {
          completed_at: string
          exercise_id: string
          id: string
          mode: string
          progress: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          exercise_id: string
          id?: string
          mode: string
          progress?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string
          exercise_id?: string
          id?: string
          mode?: string
          progress?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "study_completions_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "study_completions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      listening_attempt_checkpoints: {
        Row: {
          active_owner_id: string | null
          attempt_id: string
          bookmarked_item_ids: string[]
          checkpoint_revision: number
          created_at: string
          current_item_id: string | null
          exercise_id: string
          last_answer_revision: number
          locked_at: string | null
          media_asset_id: string
          media_sequence: string
          offset_ms: number
          paper_revision: number
          phase: string
          playback_started_at: string | null
          track_index: number
          updated_at: string
          user_id: string
          volume: number
        }
        ComputedFields: never
        Insert: {
          active_owner_id?: string | null
          attempt_id: string
          bookmarked_item_ids?: string[]
          checkpoint_revision?: number
          created_at?: string
          current_item_id?: string | null
          exercise_id: string
          last_answer_revision?: number
          locked_at?: string | null
          media_asset_id: string
          media_sequence: string
          offset_ms?: number
          paper_revision: number
          phase?: string
          playback_started_at?: string | null
          track_index?: number
          updated_at?: string
          user_id: string
          volume?: number
        }
        Update: {
          active_owner_id?: string | null
          attempt_id?: string
          bookmarked_item_ids?: string[]
          checkpoint_revision?: number
          created_at?: string
          current_item_id?: string | null
          exercise_id?: string
          last_answer_revision?: number
          locked_at?: string | null
          media_asset_id?: string
          media_sequence?: string
          offset_ms?: number
          paper_revision?: number
          phase?: string
          playback_started_at?: string | null
          track_index?: number
          updated_at?: string
          user_id?: string
          volume?: number
        }
        Relationships: [
          {
            foreignKeyName: "listening_attempt_checkpoints_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: true
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listening_attempt_checkpoints_current_item_id_fkey"
            columns: ["current_item_id"]
            isOneToOne: false
            referencedRelation: "exercise_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listening_attempt_checkpoints_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listening_attempt_checkpoints_media_asset_id_fkey"
            columns: ["media_asset_id"]
            isOneToOne: false
            referencedRelation: "media_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listening_attempt_checkpoints_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_courses: {
        Row: {
          assigned_by: string | null
          course_id: string
          created_at: string
          id: string
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          course_id: string
          created_at?: string
          id?: string
          teacher_id: string
        }
        Update: {
          assigned_by?: string | null
          course_id?: string
          created_at?: string
          id?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_courses_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_courses_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_courses_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vocab_game_sessions: {
        Row: {
          attempt_id: string
          created_at: string
          exercise_id: string
          game_mode: string
          option_mappings: NonNullable<Json>
          prompt_item_ids: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_id: string
          created_at?: string
          exercise_id: string
          game_mode: string
          option_mappings?: NonNullable<Json>
          prompt_item_ids: string[]
          user_id: string
        }
        Update: {
          attempt_id?: string
          created_at?: string
          exercise_id?: string
          game_mode?: string
          option_mappings?: NonNullable<Json>
          prompt_item_ids?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vocab_game_sessions_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: true
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vocab_game_sessions_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vocab_game_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_classroom_member: {
        Args: { p_group_id: string; p_student_email: string }
        Returns: boolean
      }
      classroom_course_results: {
        Args: { p_course_id?: string; p_group_id?: string }
        Returns: {
          assignment_id: string
          attempt_id: string
          course_id: string
          course_name: string
          exercise_id: string
          exercise_title: string
          exercise_type: string
          group_id: string
          group_name: string
          is_completed: boolean
          max_score: number
          occurred_at: string
          result_id: string
          review_unlocked: boolean
          score: number
          source_kind: string
          student_id: string
          student_name: string
        }[]
      }
      classroom_group_roster: {
        Args: { p_group_id: string }
        Returns: {
          display_name: string
          student_id: string
        }[]
      }
      classroom_roster: {
        Args: { p_assignment_id: string }
        Returns: {
          display_name: string
          is_completed: boolean
          latest_attempt_id: string
          max_score: number
          score: number
          student_id: string
          study_completed_at: string
          submitted_at: string
        }[]
      }
      classroom_student_attempt_detail: {
        Args: { p_attempt_id: string }
        Returns: Json
      }
      commit_structured_attempt_finalization: {
        Args: {
          p_answers: Json
          p_attempt_id: string
          p_expected: Json
          p_max_score: number
          p_result: Json
          p_score: number
          p_user_id: string
        }
        Returns: Json
      }
      claim_listening_ownership: {
        Args: {
          p_attempt_id: string
          p_now?: string
          p_owner_id: string
          p_user_id: string
        }
        Returns: Json
      }
      commit_timed_attempt_finalization: {
        Args: {
          p_answers: Json
          p_attempt_id: string
          p_expected: Json
          p_expected_latest_save?: string
          p_finalization_reason: string
          p_max_score: number
          p_now?: string
          p_result: Json
          p_score: number
          p_user_id: string
        }
        Returns: Json
      }
      commit_vocab_game_submission: {
        Args: {
          p_answers: Json
          p_attempt_id: string
          p_max_score: number
          p_now?: string
          p_request: Json
          p_result: Json
          p_score: number
          p_user_id: string
        }
        Returns: Json
      }
      dictation_practice_available_ids: {
        Args: { p_exercise_ids: string[]; p_user_id: string }
        Returns: string[]
      }
      dictation_publication_snapshot: {
        Args: { exercise_id: string }
        Returns: Json
      }
      exercise_publication_snapshot: {
        Args: { exercise_id: string }
        Returns: Json
      }
      get_dictation_submission: {
        Args: {
          p_assignment_id: string
          p_exercise_id: string
          p_request: Json
          p_submission_id: string
          p_user_id: string
        }
        Returns: Json
      }
      get_exercise_submission: {
        Args: {
          p_assignment_id: string
          p_exercise_id: string
          p_request: Json
          p_submission_id: string
          p_user_id: string
        }
        Returns: Json
      }
      import_exercise_draft: {
        Args: {
          p_actor_id: string
          p_actor_role: string
          p_course_id: string
          p_exercise: Json
          p_items: Json
          p_media_links: Json
          p_parts: Json
          p_skill_id: string
        }
        Returns: Json
      }
      is_unique_option_reading_part: {
        Args: { p_exercise_id: string; p_part_id: string }
        Returns: boolean
      }
      load_active_structured_attempt: {
        Args: {
          p_assignment_id?: string
          p_exercise_id: string
          p_user_id: string
        }
        Returns: Json
      }
      load_active_timed_attempt: {
        Args: {
          p_assignment_id?: string
          p_exercise_id: string
          p_now?: string
          p_user_id: string
        }
        Returns: Json
      }
      lock_listening_attempt: {
        Args: {
          p_answer_revision: number
          p_answers?: Json
          p_attempt_id: string
          p_claim_ownership: boolean
          p_expected_checkpoint_revision?: number
          p_media_asset_id: string
          p_now?: string
          p_offset_ms: number
          p_owner_id: string
          p_user_id: string
        }
        Returns: Json
      }
      mutate_dictation_practice: {
        Args: {
          p_input?: Json
          p_operation: string
          p_session_id: string
          p_user_id: string
        }
        Returns: Json
      }
      publish_dictation_snapshot: {
        Args: { exercise_id: string; expected_snapshot: Json }
        Returns: boolean
      }
      publish_dictation_study: {
        Args: {
          p_content_revision: number
          p_enabled?: boolean
          p_exercise_id: string
          p_lines: Json
        }
        Returns: undefined
      }
      publish_exercise_snapshot: {
        Args: { exercise_id: string; expected_snapshot: Json }
        Returns: boolean
      }
      save_dictation_submission: {
        Args: {
          p_answers: Json
          p_assignment_id: string
          p_exercise_id: string
          p_expected: Json
          p_request: Json
          p_result: Json
          p_submission_id: string
          p_user_id: string
        }
        Returns: Json
      }
      save_exercise_submission: {
        Args: {
          p_answers: Json
          p_assignment_id: string
          p_exercise_id: string
          p_expected: Json
          p_finalization_reason: string
          p_max_score: number
          p_metadata: Json
          p_request: Json
          p_result: Json
          p_score: number
          p_submission_id: string
          p_user_id: string
        }
        Returns: Json
      }
      save_listening_checkpoint: {
        Args: {
          p_answer_revision?: number
          p_answers?: Json
          p_attempt_id: string
          p_bookmarked_item_ids: string[]
          p_claim_ownership: boolean
          p_current_item_id: string
          p_expected_checkpoint_revision: number
          p_media_asset_id: string
          p_now?: string
          p_offset_ms: number
          p_owner_id: string
          p_paper_revision: number
          p_phase: string
          p_track_index: number
          p_user_id: string
          p_volume: number
        }
        Returns: Json
      }
      save_structured_section_progress: {
        Args: {
          p_answers: Json
          p_assignment_id: string
          p_exercise_id: string
          p_part_id: string
          p_user_id: string
        }
        Returns: Json
      }
      save_timed_attempt_answers: {
        Args: {
          p_answer_revision?: number
          p_answers: Json
          p_attempt_id: string
          p_now?: string
          p_owner_id?: string
          p_user_id: string
        }
        Returns: Json
      }
      start_dictation_practice: {
        Args: {
          p_exercise_id: string
          p_review_result_id?: string
          p_tab?: string
          p_user_id: string
        }
        Returns: Json
      }
      start_timed_attempt: {
        Args: {
          p_assignment_id: string
          p_digital_listening?: boolean
          p_digital_reading?: boolean
          p_duration_minutes: number
          p_exercise_id: string
          p_expected_revision?: number
          p_initial_item_id?: string
          p_initial_media_asset_id?: string
          p_media_sequence?: string
          p_now?: string
          p_owner_id?: string
          p_user_id: string
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
