
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "answer_keys": {
                  Row: {
                    "answer": NonNullable<Json>,"created_at": string,"exercise_item_id": string,"id": string,"scoring_config": Json | null,"updated_at": string
                  }
                  Insert: {
                    "answer": NonNullable<Json>,"created_at"?: string,"exercise_item_id": string,"id"?: string,"scoring_config"?: Json | null,"updated_at"?: string
                  }
                  Update: {
                    "answer"?: NonNullable<Json>,"created_at"?: string,"exercise_item_id"?: string,"id"?: string,"scoring_config"?: Json | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "answer_keys_exercise_item_id_fkey"
      columns: ["exercise_item_id"]
isOneToOne: true
      referencedRelation: "exercise_items"
      referencedColumns: ["id"]
    }
                  ]
                },"attempt_answers": {
                  Row: {
                    "answered_at": string,"attempt_id": string,"exercise_item_id": string,"feedback": Json | null,"id": string,"is_correct": boolean | null,"response": NonNullable<Json>,"score": number | null
                  }
                  Insert: {
                    "answered_at"?: string,"attempt_id": string,"exercise_item_id": string,"feedback"?: Json | null,"id"?: string,"is_correct"?: boolean | null,"response": NonNullable<Json>,"score"?: number | null
                  }
                  Update: {
                    "answered_at"?: string,"attempt_id"?: string,"exercise_item_id"?: string,"feedback"?: Json | null,"id"?: string,"is_correct"?: boolean | null,"response"?: NonNullable<Json>,"score"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "attempt_answers_attempt_id_fkey"
      columns: ["attempt_id"]
isOneToOne: false
      referencedRelation: "attempts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attempt_answers_exercise_item_id_fkey"
      columns: ["exercise_item_id"]
isOneToOne: false
      referencedRelation: "exercise_items"
      referencedColumns: ["id"]
    }
                  ]
                },"attempts": {
                  Row: {
                    "assignment_id": string | null,"exercise_id": string,"expires_at": string | null,"finalization_reason": string | null,"id": string,"max_score": number | null,"metadata": Json | null,"score": number | null,"started_at": string,"submitted_at": string | null,"user_id": string
                  }
                  Insert: {
                    "assignment_id"?: string | null,"exercise_id": string,"expires_at"?: string | null,"finalization_reason"?: string | null,"id"?: string,"max_score"?: number | null,"metadata"?: Json | null,"score"?: number | null,"started_at"?: string,"submitted_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "assignment_id"?: string | null,"exercise_id"?: string,"expires_at"?: string | null,"finalization_reason"?: string | null,"id"?: string,"max_score"?: number | null,"metadata"?: Json | null,"score"?: number | null,"started_at"?: string,"submitted_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attempts_assignment_id_fkey"
      columns: ["assignment_id"]
isOneToOne: false
      referencedRelation: "classroom_assignments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attempts_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attempts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"classroom_assignments": {
                  Row: {
                    "created_at": string,"exercise_id": string,"group_id": string,"id": string
                  }
                  Insert: {
                    "created_at"?: string,"exercise_id": string,"group_id": string,"id"?: string
                  }
                  Update: {
                    "created_at"?: string,"exercise_id"?: string,"group_id"?: string,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "classroom_assignments_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "classroom_assignments_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "classroom_groups"
      referencedColumns: ["id"]
    }
                  ]
                },"classroom_groups": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"teacher_id": string
                  }
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"teacher_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"teacher_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "classroom_groups_teacher_id_fkey"
      columns: ["teacher_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"classroom_members": {
                  Row: {
                    "created_at": string,"group_id": string,"student_id": string
                  }
                  Insert: {
                    "created_at"?: string,"group_id": string,"student_id": string
                  }
                  Update: {
                    "created_at"?: string,"group_id"?: string,"student_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "classroom_members_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "classroom_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "classroom_members_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"course_skills": {
                  Row: {
                    "course_id": string,"skill_id": string
                  }
                  Insert: {
                    "course_id": string,"skill_id": string
                  }
                  Update: {
                    "course_id"?: string,"skill_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "course_skills_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_skills_skill_id_fkey"
      columns: ["skill_id"]
isOneToOne: false
      referencedRelation: "skills"
      referencedColumns: ["id"]
    }
                  ]
                },"courses": {
                  Row: {
                    "created_at": string,"description": string | null,"id": string,"is_published": boolean,"level": string | null,"name": string,"slug": string,"updated_at": string
                  }
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_published"?: boolean,"level"?: string | null,"name": string,"slug": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_published"?: boolean,"level"?: string | null,"name"?: string,"slug"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"dictation_submission_receipts": {
                  Row: {
                    "assignment_id": string | null,"exercise_id": string,"request": NonNullable<Json>,"result": NonNullable<Json>,"submission_id": string,"user_id": string
                  }
                  Insert: {
                    "assignment_id"?: string | null,"exercise_id": string,"request": NonNullable<Json>,"result": NonNullable<Json>,"submission_id": string,"user_id": string
                  }
                  Update: {
                    "assignment_id"?: string | null,"exercise_id"?: string,"request"?: NonNullable<Json>,"result"?: NonNullable<Json>,"submission_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "dictation_submission_receipts_assignment_id_fkey"
      columns: ["assignment_id"]
isOneToOne: false
      referencedRelation: "classroom_assignments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dictation_submission_receipts_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dictation_submission_receipts_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: true
      referencedRelation: "attempts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dictation_submission_receipts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"enrollments": {
                  Row: {
                    "course_id": string,"created_at": string,"id": string,"status": string,"user_id": string
                  }
                  Insert: {
                    "course_id": string,"created_at"?: string,"id"?: string,"status"?: string,"user_id": string
                  }
                  Update: {
                    "course_id"?: string,"created_at"?: string,"id"?: string,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "enrollments_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "enrollments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"exercise_items": {
                  Row: {
                    "content": NonNullable<Json>,"created_at": string,"exercise_id": string,"id": string,"item_kind": string,"media_segment_id": string | null,"part_id": string | null,"position": number,"prompt": string | null,"source_ref": Json | null,"stable_key": string | null
                  }
                  Insert: {
                    "content": NonNullable<Json>,"created_at"?: string,"exercise_id": string,"id"?: string,"item_kind"?: string,"media_segment_id"?: string | null,"part_id"?: string | null,"position": number,"prompt"?: string | null,"source_ref"?: Json | null,"stable_key"?: string | null
                  }
                  Update: {
                    "content"?: NonNullable<Json>,"created_at"?: string,"exercise_id"?: string,"id"?: string,"item_kind"?: string,"media_segment_id"?: string | null,"part_id"?: string | null,"position"?: number,"prompt"?: string | null,"source_ref"?: Json | null,"stable_key"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "exercise_items_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_items_media_segment_id_fkey"
      columns: ["media_segment_id"]
isOneToOne: false
      referencedRelation: "media_segments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_items_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "exercise_parts"
      referencedColumns: ["id"]
    }
                  ]
                },"exercise_media_links": {
                  Row: {
                    "alt_text": string | null,"created_at": string,"exercise_id": string,"exercise_item_id": string | null,"id": string,"media_asset_id": string,"part_id": string | null,"role": string,"slot_key": string
                  }
                  Insert: {
                    "alt_text"?: string | null,"created_at"?: string,"exercise_id": string,"exercise_item_id"?: string | null,"id"?: string,"media_asset_id": string,"part_id"?: string | null,"role": string,"slot_key"?: string
                  }
                  Update: {
                    "alt_text"?: string | null,"created_at"?: string,"exercise_id"?: string,"exercise_item_id"?: string | null,"id"?: string,"media_asset_id"?: string,"part_id"?: string | null,"role"?: string,"slot_key"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "exercise_media_links_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_media_links_exercise_item_id_fkey"
      columns: ["exercise_item_id"]
isOneToOne: false
      referencedRelation: "exercise_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_media_links_media_asset_id_fkey"
      columns: ["media_asset_id"]
isOneToOne: false
      referencedRelation: "media_assets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_media_links_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "exercise_parts"
      referencedColumns: ["id"]
    }
                  ]
                },"exercise_parts": {
                  Row: {
                    "created_at": string,"exercise_id": string,"id": string,"instructions": string | null,"metadata": NonNullable<Json>,"part_key": string,"position": number,"stimulus": NonNullable<Json>,"title": string,"updated_at": string
                  }
                  Insert: {
                    "created_at"?: string,"exercise_id": string,"id"?: string,"instructions"?: string | null,"metadata"?: NonNullable<Json>,"part_key": string,"position": number,"stimulus"?: NonNullable<Json>,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"exercise_id"?: string,"id"?: string,"instructions"?: string | null,"metadata"?: NonNullable<Json>,"part_key"?: string,"position"?: number,"stimulus"?: NonNullable<Json>,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "exercise_parts_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    }
                  ]
                },"exercise_submission_receipts": {
                  Row: {
                    "assignment_id": string | null,"exercise_id": string,"request": NonNullable<Json>,"result": NonNullable<Json>,"submission_id": string,"user_id": string
                  }
                  Insert: {
                    "assignment_id"?: string | null,"exercise_id": string,"request": NonNullable<Json>,"result": NonNullable<Json>,"submission_id": string,"user_id": string
                  }
                  Update: {
                    "assignment_id"?: string | null,"exercise_id"?: string,"request"?: NonNullable<Json>,"result"?: NonNullable<Json>,"submission_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "exercise_submission_receipts_assignment_id_fkey"
      columns: ["assignment_id"]
isOneToOne: false
      referencedRelation: "classroom_assignments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_submission_receipts_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_submission_receipts_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: true
      referencedRelation: "attempts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_submission_receipts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"exercises": {
                  Row: {
                    "attribution": string | null,"content_version": string | null,"created_at": string,"created_by": string | null,"difficulty": string | null,"exercise_type": string,"external_code": string | null,"id": string,"instructions": string | null,"is_published": boolean,"permission_status": string,"settings": NonNullable<Json>,"skill_id": string,"slug": string,"source_provider": string,"source_url": string | null,"title": string,"updated_at": string
                  }
                  Insert: {
                    "attribution"?: string | null,"content_version"?: string | null,"created_at"?: string,"created_by"?: string | null,"difficulty"?: string | null,"exercise_type": string,"external_code"?: string | null,"id"?: string,"instructions"?: string | null,"is_published"?: boolean,"permission_status"?: string,"settings"?: NonNullable<Json>,"skill_id": string,"slug": string,"source_provider"?: string,"source_url"?: string | null,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "attribution"?: string | null,"content_version"?: string | null,"created_at"?: string,"created_by"?: string | null,"difficulty"?: string | null,"exercise_type"?: string,"external_code"?: string | null,"id"?: string,"instructions"?: string | null,"is_published"?: boolean,"permission_status"?: string,"settings"?: NonNullable<Json>,"skill_id"?: string,"slug"?: string,"source_provider"?: string,"source_url"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "exercises_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercises_skill_id_fkey"
      columns: ["skill_id"]
isOneToOne: false
      referencedRelation: "skills"
      referencedColumns: ["id"]
    }
                  ]
                },"media_assets": {
                  Row: {
                    "asset_kind": string,"created_at": string,"created_by": string | null,"duration_ms": number | null,"id": string,"metadata": Json | null,"mime_type": string | null,"object_key": string,"provider": string,"size_bytes": number | null,"upload_state": string
                  }
                  Insert: {
                    "asset_kind"?: string,"created_at"?: string,"created_by"?: string | null,"duration_ms"?: number | null,"id"?: string,"metadata"?: Json | null,"mime_type"?: string | null,"object_key": string,"provider"?: string,"size_bytes"?: number | null,"upload_state"?: string
                  }
                  Update: {
                    "asset_kind"?: string,"created_at"?: string,"created_by"?: string | null,"duration_ms"?: number | null,"id"?: string,"metadata"?: Json | null,"mime_type"?: string | null,"object_key"?: string,"provider"?: string,"size_bytes"?: number | null,"upload_state"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "media_assets_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"media_segments": {
                  Row: {
                    "end_ms": number,"id": string,"media_asset_id": string,"metadata": Json | null,"position": number | null,"start_ms": number
                  }
                  Insert: {
                    "end_ms": number,"id"?: string,"media_asset_id": string,"metadata"?: Json | null,"position"?: number | null,"start_ms": number
                  }
                  Update: {
                    "end_ms"?: number,"id"?: string,"media_asset_id"?: string,"metadata"?: Json | null,"position"?: number | null,"start_ms"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "media_segments_media_asset_id_fkey"
      columns: ["media_asset_id"]
isOneToOne: false
      referencedRelation: "media_assets"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string | null,"id": string,"role": string,"updated_at": string
                  }
                  Insert: {
                    "created_at"?: string,"display_name"?: string | null,"id": string,"role"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string | null,"id"?: string,"role"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"skills": {
                  Row: {
                    "code": string,"id": string,"name": string
                  }
                  Insert: {
                    "code": string,"id"?: string,"name": string
                  }
                  Update: {
                    "code"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"study_completions": {
                  Row: {
                    "completed_at": string,"exercise_id": string,"id": string,"mode": string,"progress": NonNullable<Json>,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "completed_at"?: string,"exercise_id": string,"id"?: string,"mode": string,"progress"?: NonNullable<Json>,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "completed_at"?: string,"exercise_id"?: string,"id"?: string,"mode"?: string,"progress"?: NonNullable<Json>,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "study_completions_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "study_completions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "add_classroom_member":
{ Args: { "p_group_id": string,"p_student_email": string }; Returns: boolean
                           },
"classroom_group_roster":
{ Args: { "p_group_id": string }; Returns: {
              "display_name": string,"student_id": string
            }[]
                           },
"classroom_roster":
{ Args: { "p_assignment_id": string }; Returns: {
              "display_name": string,"max_score": number,"score": number,"student_id": string,"submitted_at": string
            }[]
                           },
"commit_timed_attempt_finalization":
{ Args: { "p_answers": Json,"p_attempt_id": string,"p_expected": Json,"p_expected_latest_save"?: string,"p_finalization_reason": string,"p_max_score": number,"p_now"?: string,"p_result": Json,"p_score": number,"p_user_id": string }; Returns: Json
                           },
"dictation_publication_snapshot":
{ Args: { "exercise_id": string }; Returns: Json
                           },
"exercise_publication_snapshot":
{ Args: { "exercise_id": string }; Returns: Json
                           },
"get_dictation_submission":
{ Args: { "p_assignment_id": string | null,"p_exercise_id": string,"p_request": Json,"p_submission_id": string,"p_user_id": string }; Returns: Json
                           },
"get_exercise_submission":
{ Args: { "p_assignment_id": string | null,"p_exercise_id": string,"p_request": Json,"p_submission_id": string,"p_user_id": string }; Returns: Json
                           },
"import_exercise_draft":
{ Args: { "p_actor_id": string,"p_actor_role": string,"p_exercise": Json,"p_items": Json,"p_media_links": Json,"p_parts": Json,"p_skill_id": string }; Returns: Json
                           },
"load_active_timed_attempt":
{ Args: { "p_exercise_id": string,"p_now"?: string | null,"p_user_id": string }; Returns: Json
                           },
"publish_dictation_snapshot":
{ Args: { "exercise_id": string,"expected_snapshot": Json }; Returns: boolean
                           },
"publish_exercise_snapshot":
{ Args: { "exercise_id": string,"expected_snapshot": Json }; Returns: boolean
                           },
"save_dictation_submission":
{ Args: { "p_answers": Json,"p_assignment_id": string | null,"p_exercise_id": string,"p_expected": Json,"p_request": Json,"p_result": Json,"p_submission_id": string,"p_user_id": string }; Returns: Json
                           },
"save_exercise_submission":
{ Args: { "p_answers": Json,"p_assignment_id": string | null,"p_exercise_id": string,"p_expected": Json,"p_finalization_reason": string,"p_max_score": number,"p_metadata": Json,"p_request": Json,"p_result": Json,"p_score": number,"p_submission_id": string,"p_user_id": string }; Returns: Json
                           },
"save_timed_attempt_answers":
{ Args: { "p_answers": Json,"p_attempt_id": string,"p_now"?: string | null,"p_user_id": string }; Returns: Json
                           },
"start_timed_attempt":
{ Args: { "p_assignment_id": string | null,"p_duration_minutes": number | null,"p_exercise_id": string,"p_now"?: string | null,"p_user_id": string }; Returns: Json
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
