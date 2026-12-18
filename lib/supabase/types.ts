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
    PostgrestVersion: "17.1"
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
      channel_members: {
        Row: {
          channel_id: string
          id: string
          joined_at: string
          member_id: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          id?: string
          joined_at?: string
          member_id: string
          project_id: string
        }
        Update: {
          channel_id?: string
          id?: string
          joined_at?: string
          member_id?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_members_channel_fkey"
            columns: ["channel_id", "project_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "channel_members_member_fkey"
            columns: ["member_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      channels: {
        Row: {
          allow_ai: boolean
          created_at: string
          created_by: string | null
          event_id: string | null
          id: string
          is_default: boolean
          is_private: boolean
          milestone_id: string | null
          name: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          allow_ai?: boolean
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          id?: string
          is_default?: boolean
          is_private?: boolean
          milestone_id?: string | null
          name: string
          project_id: string
        }
        Update: {
          allow_ai?: boolean
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          id?: string
          is_default?: boolean
          is_private?: boolean
          milestone_id?: string | null
          name?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channels_creator_fkey"
            columns: ["created_by", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "channels_event_fkey"
            columns: ["event_id", "project_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "channels_milestone_project_fkey"
            columns: ["milestone_id", "project_id"]
            isOneToOne: false
            referencedRelation: "milestones"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "channels_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      checkin_review_jobs: {
        Row: {
          checkin_id: string
          created_at: string
          processed_at: string | null
        }
        ComputedFields: never
        Insert: {
          checkin_id: string
          created_at?: string
          processed_at?: string | null
        }
        Update: {
          checkin_id?: string
          created_at?: string
          processed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checkin_review_jobs_checkin_id_fkey"
            columns: ["checkin_id"]
            isOneToOne: true
            referencedRelation: "checkins"
            referencedColumns: ["id"]
          },
        ]
      }
      checkins: {
        Row: {
          created_at: string
          id: string
          kind: string
          member_id: string
          note: string | null
          parent_checkin_id: string | null
          period: string | null
          progress: number
          project_id: string
          request_id: string | null
          round: number
          task_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          member_id: string
          note?: string | null
          parent_checkin_id?: string | null
          period?: string | null
          progress: number
          project_id: string
          request_id?: string | null
          round?: number
          task_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          member_id?: string
          note?: string | null
          parent_checkin_id?: string | null
          period?: string | null
          progress?: number
          project_id?: string
          request_id?: string | null
          round?: number
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkins_member_fkey"
            columns: ["member_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "checkins_parent_fkey"
            columns: ["parent_checkin_id", "task_id", "project_id", "member_id"]
            isOneToOne: false
            referencedRelation: "checkins"
            referencedColumns: ["id", "task_id", "project_id", "member_id"]
          },
          {
            foreignKeyName: "checkins_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkins_task_fkey"
            columns: ["task_id", "project_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      peer_reviews: {
        Row: {
          comment: string | null
          created_at: string
          project_id: string
          reviewee_id: string
          reviewer_id: string
          score: number
          updated_at: string
        }
        Insert: {
          comment?: string | null
          created_at?: string
          project_id: string
          reviewee_id: string
          reviewer_id: string
          score: number
          updated_at?: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          project_id?: string
          reviewee_id?: string
          reviewer_id?: string
          score?: number
          updated_at?: string
        }
        Relationships: []
      }
      contribution_review_votes: {
        Row: {
          choice: string
          created_at: string
          member_id: string
          project_id: string
          updated_at: string
          version: number
        }
        Insert: {
          choice?: string
          created_at?: string
          member_id: string
          project_id: string
          updated_at?: string
          version: number
        }
        Update: {
          choice?: string
          created_at?: string
          member_id?: string
          project_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      contribution_reviews: {
        Row: {
          channel_id: string
          closed_at: string | null
          final: Json | null
          final_kind: string | null
          ta_email: string | null
          confirmed: Json | null
          confirmed_at: string | null
          confirmed_version: number | null
          draft: Json | null
          drafted_at: string | null
          drafted_by: string | null
          drafted_until: string | null
          opened_at: string
          project_id: string
          version: number
        }
        Insert: {
          channel_id: string
          closed_at?: string | null
          final?: Json | null
          final_kind?: string | null
          ta_email?: string | null
          confirmed?: Json | null
          confirmed_at?: string | null
          confirmed_version?: number | null
          draft?: Json | null
          drafted_at?: string | null
          drafted_by?: string | null
          drafted_until?: string | null
          opened_at?: string
          project_id: string
          version?: number
        }
        Update: {
          channel_id?: string
          closed_at?: string | null
          final?: Json | null
          final_kind?: string | null
          ta_email?: string | null
          confirmed?: Json | null
          confirmed_at?: string | null
          confirmed_version?: number | null
          draft?: Json | null
          drafted_at?: string | null
          drafted_by?: string | null
          drafted_until?: string | null
          opened_at?: string
          project_id?: string
          version?: number
        }
        Relationships: []
      }
      contributions: {
        Row: {
          content: string
          created_at: string
          event_id: string | null
          id: string
          kind: string
          member_id: string
          project_id: string
          source_key: string
          task_id: string | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          event_id?: string | null
          id?: string
          kind: string
          member_id: string
          project_id: string
          source_key: string
          task_id?: string | null
        }
        Update: {
          content?: string
          created_at?: string
          event_id?: string | null
          id?: string
          kind?: string
          member_id?: string
          project_id?: string
          source_key?: string
          task_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contributions_event_fkey"
            columns: ["event_id", "project_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "contributions_member_fkey"
            columns: ["member_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "contributions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contributions_task_fkey"
            columns: ["task_id", "project_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      division_confirmations: {
        Row: {
          comment: string | null
          created_at: string
          draft_id: string
          member_id: string
          result: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          draft_id: string
          member_id: string
          result: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          draft_id?: string
          member_id?: string
          result?: string
        }
        Relationships: [
          {
            foreignKeyName: "division_confirmations_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "division_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "division_confirmations_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      division_drafts: {
        Row: {
          created_by: string
          id: string
          import_id: string | null
          llm_raw: Json | null
          milestone_id: string | null
          open_questions: NonNullable<Json>
          project_id: string
          source: string
          status: string
          tasks: NonNullable<Json>
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_by: string
          id?: string
          import_id?: string | null
          llm_raw?: Json | null
          milestone_id?: string | null
          open_questions?: NonNullable<Json>
          project_id: string
          source: string
          status: string
          tasks?: NonNullable<Json>
          updated_at?: string
          version: number
        }
        Update: {
          created_by?: string
          id?: string
          import_id?: string | null
          llm_raw?: Json | null
          milestone_id?: string | null
          open_questions?: NonNullable<Json>
          project_id?: string
          source?: string
          status?: string
          tasks?: NonNullable<Json>
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "division_drafts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "division_drafts_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "transcript_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "division_drafts_import_milestone_fkey"
            columns: ["import_id", "milestone_id"]
            isOneToOne: false
            referencedRelation: "transcript_imports"
            referencedColumns: ["id", "milestone_id"]
          },
          {
            foreignKeyName: "division_drafts_milestone_project_fkey"
            columns: ["milestone_id", "project_id"]
            isOneToOne: false
            referencedRelation: "milestones"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "division_drafts_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      event_votes: {
        Row: {
          choice: string
          created_at: string
          event_id: string
          id: string
          member_id: string
          project_id: string
          updated_at: string
          version: number
          vote_type: string
        }
        ComputedFields: never
        Insert: {
          choice: string
          created_at?: string
          event_id: string
          id?: string
          member_id: string
          project_id: string
          updated_at?: string
          version?: number
          vote_type: string
        }
        Update: {
          choice?: string
          created_at?: string
          event_id?: string
          id?: string
          member_id?: string
          project_id?: string
          updated_at?: string
          version?: number
          vote_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_votes_event_fkey"
            columns: ["event_id", "project_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "event_votes_member_fkey"
            columns: ["member_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "event_votes_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          adopted_draft_id: string | null
          adopted_proposal_id: string | null
          adopted_at: string | null
          ai_proposals: NonNullable<Json>
          ai_summary: string | null
          coordinator_id: string | null
          emailed_at: string | null
          end_vote_started_at: string | null
          end_vote_started_by: string | null
          id: string
          involved_member_ids: string[]
          project_id: string
          proposal_version: number
          reason: string
          red_at: string | null
          resolved_at: string | null
          severity: string | null
          source_key: string
          started_at: string
          status: string | null
          takeover_previous_owner_ids: string[] | null
          task_id: string
          type: string
        }
        ComputedFields: never
        Insert: {
          adopted_draft_id?: string | null
          adopted_proposal_id?: string | null
          adopted_at?: string | null
          ai_proposals?: NonNullable<Json>
          ai_summary?: string | null
          coordinator_id?: string | null
          emailed_at?: string | null
          end_vote_started_at?: string | null
          end_vote_started_by?: string | null
          id?: string
          involved_member_ids?: string[]
          project_id: string
          proposal_version?: number
          reason: string
          red_at?: string | null
          resolved_at?: string | null
          severity?: never
          source_key: string
          started_at?: string
          status?: never
          takeover_previous_owner_ids?: string[] | null
          task_id: string
          type?: string
        }
        Update: {
          adopted_draft_id?: string | null
          adopted_proposal_id?: string | null
          adopted_at?: string | null
          ai_proposals?: NonNullable<Json>
          ai_summary?: string | null
          coordinator_id?: string | null
          emailed_at?: string | null
          end_vote_started_at?: string | null
          end_vote_started_by?: string | null
          id?: string
          involved_member_ids?: string[]
          project_id?: string
          proposal_version?: number
          reason?: string
          red_at?: string | null
          resolved_at?: string | null
          severity?: never
          source_key?: string
          started_at?: string
          status?: never
          takeover_previous_owner_ids?: string[] | null
          task_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_adopted_draft_fkey"
            columns: ["adopted_draft_id", "project_id"]
            isOneToOne: false
            referencedRelation: "division_drafts"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "events_coordinator_fkey"
            columns: ["coordinator_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "events_end_vote_member_fkey"
            columns: ["end_vote_started_by", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "events_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_task_fkey"
            columns: ["task_id", "project_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      help_request_groups: {
        Row: {
          asked_at: string
          closed_at: string | null
          content: string
          event_id: string | null
          id: string
          project_id: string
          requester_id: string
          status: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          asked_at?: string
          closed_at?: string | null
          content: string
          event_id?: string | null
          id?: string
          project_id: string
          requester_id: string
          status?: string
          task_id: string
        }
        Update: {
          asked_at?: string
          closed_at?: string | null
          content?: string
          event_id?: string | null
          id?: string
          project_id?: string
          requester_id?: string
          status?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "help_groups_event_fkey"
            columns: ["event_id", "project_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "help_groups_requester_fkey"
            columns: ["requester_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "help_groups_task_fkey"
            columns: ["task_id", "project_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "help_request_groups_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      help_requests: {
        Row: {
          group_id: string
          id: string
          project_id: string
          recipient_id: string
          responded_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          id?: string
          project_id: string
          recipient_id: string
          responded_at?: string | null
          status?: string
        }
        Update: {
          group_id?: string
          id?: string
          project_id?: string
          recipient_id?: string
          responded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "help_requests_group_fkey"
            columns: ["group_id", "project_id"]
            isOneToOne: false
            referencedRelation: "help_request_groups"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "help_requests_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "help_requests_recipient_fkey"
            columns: ["recipient_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      invites: {
        Row: {
          code: string
          expires_at: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          expires_at: string
          project_id: string
        }
        Update: {
          code?: string
          expires_at?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invites_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      members: {
        Row: {
          color: string
          display_name: string
          id: string
          joined_at: string
          project_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color: string
          display_name: string
          id?: string
          joined_at?: string
          project_id: string
          user_id: string
        }
        Update: {
          color?: string
          display_name?: string
          id?: string
          joined_at?: string
          project_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          channel_id: string
          content: string
          created_at: string
          id: string
          project_id: string
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          content: string
          created_at?: string
          id?: string
          project_id: string
          sender_id: string
        }
        Update: {
          channel_id?: string
          content?: string
          created_at?: string
          id?: string
          project_id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_channel_fkey"
            columns: ["channel_id", "project_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "messages_sender_fkey"
            columns: ["sender_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      milestone_lock_tokens: {
        Row: {
          lock_token: string
          milestone_id: string
        }
        ComputedFields: never
        Insert: {
          lock_token?: string
          milestone_id: string
        }
        Update: {
          lock_token?: string
          milestone_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "milestone_lock_tokens_milestone_id_fkey"
            columns: ["milestone_id"]
            isOneToOne: true
            referencedRelation: "milestone_locks"
            referencedColumns: ["milestone_id"]
          },
        ]
      }
      milestone_locks: {
        Row: {
          expires_at: string
          locked_by: string
          milestone_id: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          expires_at?: string
          locked_by: string
          milestone_id: string
          project_id: string
          updated_at?: string
        }
        Update: {
          expires_at?: string
          locked_by?: string
          milestone_id?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "milestone_locks_member_project_fkey"
            columns: ["locked_by", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "milestone_locks_milestone_project_fkey"
            columns: ["milestone_id", "project_id"]
            isOneToOne: false
            referencedRelation: "milestones"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      milestones: {
        Row: {
          created_at: string
          created_by: string
          end_date: string
          id: string
          name: string
          project_id: string
          start_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          end_date: string
          id?: string
          name: string
          project_id: string
          start_date: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          end_date?: string
          id?: string
          name?: string
          project_id?: string
          start_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "milestones_creator_project_fkey"
            columns: ["created_by", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "milestones_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          dedupe_key: string | null
          id: string
          kind: string
          link: string | null
          member_id: string
          project_id: string
          read_at: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: string
          kind: string
          link?: string | null
          member_id: string
          project_id: string
          read_at?: string | null
          title: string
        }
        Update: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: string
          kind?: string
          link?: string | null
          member_id?: string
          project_id?: string
          read_at?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_member_fkey"
            columns: ["member_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "notifications_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_color: string
          created_at: string
          display_name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_color: string
          created_at?: string
          display_name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_color?: string
          created_at?: string
          display_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          countdown_hours: number
          course: string
          created_at: string
          created_by: string
          final_deadline: string
          id: string
          is_test: boolean
          member_count: number
          ta_emails: string[]
          team_name: string
          time_shift_minutes: number
          title: string
          weekly_report_dow: number
          weekly_report_time: string
        }
        ComputedFields: never
        Insert: {
          countdown_hours?: number
          course: string
          created_at?: string
          created_by: string
          final_deadline: string
          id?: string
          is_test?: boolean
          member_count: number
          ta_emails?: string[]
          team_name: string
          time_shift_minutes?: number
          title: string
          weekly_report_dow?: number
          weekly_report_time?: string
        }
        Update: {
          countdown_hours?: number
          course?: string
          created_at?: string
          created_by?: string
          final_deadline?: string
          id?: string
          is_test?: boolean
          member_count?: number
          ta_emails?: string[]
          team_name?: string
          time_shift_minutes?: number
          title?: string
          weekly_report_dow?: number
          weekly_report_time?: string
        }
        Relationships: []
      }
      reviews: {
        Row: {
          checkin_id: string
          checkin_member_id: string
          created_at: string
          id: string
          kind: string
          neutral_question: string | null
          project_id: string
          question: string | null
          recheck_due_at: string | null
          result: string | null
          reviewed_at: string | null
          reviewer_id: string
          round: number
          trigger_checkin_id: string | null
        }
        ComputedFields: never
        Insert: {
          checkin_id: string
          checkin_member_id: string
          created_at?: string
          id?: string
          kind?: string
          neutral_question?: string | null
          project_id: string
          question?: string | null
          recheck_due_at?: string | null
          result?: string | null
          reviewed_at?: string | null
          reviewer_id: string
          round?: number
          trigger_checkin_id?: string | null
        }
        Update: {
          checkin_id?: string
          checkin_member_id?: string
          created_at?: string
          id?: string
          kind?: string
          neutral_question?: string | null
          project_id?: string
          question?: string | null
          recheck_due_at?: string | null
          result?: string | null
          reviewed_at?: string | null
          reviewer_id?: string
          round?: number
          trigger_checkin_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reviews_checkin_fkey"
            columns: ["checkin_id", "project_id", "checkin_member_id"]
            isOneToOne: false
            referencedRelation: "checkins"
            referencedColumns: ["id", "project_id", "member_id"]
          },
          {
            foreignKeyName: "reviews_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_reviewer_fkey"
            columns: ["reviewer_id", "project_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      speaker_aliases: {
        Row: {
          alias: string
          member_id: string | null
          project_id: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          member_id?: string | null
          project_id: string
        }
        Update: {
          alias?: string
          member_id?: string | null
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "speaker_aliases_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "speaker_aliases_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      task_assignees: {
        Row: {
          joined_via: string
          member_id: string
          part: string | null
          task_id: string
        }
        ComputedFields: never
        Insert: {
          joined_via?: string
          member_id: string
          part?: string | null
          task_id: string
        }
        Update: {
          joined_via?: string
          member_id?: string
          part?: string | null
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_assignees_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_assignees_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          created_at: string
          deadline: string
          draft_id: string
          evidence: number[]
          id: string
          milestone_id: string | null
          progress: number
          project_id: string
          report_anchor_at: string | null
          report_every_days: number | null
          report_time: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deadline: string
          draft_id: string
          evidence?: number[]
          id?: string
          milestone_id?: string | null
          progress?: number
          project_id: string
          report_anchor_at?: string | null
          report_every_days?: number | null
          report_time?: string
          title: string
        }
        Update: {
          created_at?: string
          deadline?: string
          draft_id?: string
          evidence?: number[]
          id?: string
          milestone_id?: string | null
          progress?: number
          project_id?: string
          report_anchor_at?: string | null
          report_every_days?: number | null
          report_time?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "division_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_draft_milestone_fkey"
            columns: ["draft_id", "milestone_id"]
            isOneToOne: false
            referencedRelation: "division_drafts"
            referencedColumns: ["id", "milestone_id"]
          },
          {
            foreignKeyName: "tasks_milestone_project_fkey"
            columns: ["milestone_id", "project_id"]
            isOneToOne: false
            referencedRelation: "milestones"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      transcript_imports: {
        Row: {
          channel_id: string | null
          created_at: string
          created_by: string
          error: string | null
          id: string
          meeting_date: string | null
          message_count: number
          messages_until: string | null
          milestone_id: string | null
          project_id: string
          status: string
          title: string | null
        }
        ComputedFields: never
        Insert: {
          channel_id?: string | null
          created_at?: string
          created_by: string
          error?: string | null
          id?: string
          meeting_date?: string | null
          message_count: number
          messages_until?: string | null
          milestone_id?: string | null
          project_id: string
          status: string
          title?: string | null
        }
        Update: {
          channel_id?: string | null
          created_at?: string
          created_by?: string
          error?: string | null
          id?: string
          meeting_date?: string | null
          message_count?: number
          messages_until?: string | null
          milestone_id?: string | null
          project_id?: string
          status?: string
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transcript_imports_channel_project_fkey"
            columns: ["channel_id", "project_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "transcript_imports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcript_imports_milestone_project_fkey"
            columns: ["milestone_id", "project_id"]
            isOneToOne: false
            referencedRelation: "milestones"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "transcript_imports_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      transcript_messages: {
        Row: {
          date: string | null
          idx: number
          import_id: string
          member_id: string | null
          speaker_raw: string
          text: string
          time: string | null
        }
        ComputedFields: never
        Insert: {
          date?: string | null
          idx: number
          import_id: string
          member_id?: string | null
          speaker_raw: string
          text: string
          time?: string | null
        }
        Update: {
          date?: string | null
          idx?: number
          import_id?: string
          member_id?: string | null
          speaker_raw?: string
          text?: string
          time?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transcript_messages_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "transcript_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcript_messages_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      week3_ta_email_jobs: {
        Row: {
          attempts: number
          event_id: string
          first_attempt_at: string
          last_error: string | null
          lease_token: string | null
          lease_until: string | null
          next_attempt_at: string
          payload: NonNullable<Json>
          provider_id: string | null
          simulated: boolean
          state: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          event_id: string
          first_attempt_at?: string
          last_error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          payload: NonNullable<Json>
          provider_id?: string | null
          simulated: boolean
          state?: string
        }
        Update: {
          attempts?: number
          event_id?: string
          first_attempt_at?: string
          last_error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          payload?: NonNullable<Json>
          provider_id?: string | null
          simulated?: boolean
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "week3_ta_email_jobs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: true
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      activate_draft: { Args: { p_draft_id: string }; Returns: undefined }
      activate_week2_draft: {
        Args: {
          p_draft_id: string
          p_expected_members: string[]
          p_expected_milestone_updated_at: string
          p_expected_updated_at: string
          p_lock_token: string
          p_member_id: string
        }
        Returns: Json
      }
      assert_week2_milestone_lock: {
        Args: {
          p_lock_token: string
          p_member_id: string
          p_milestone_id: string
          p_project_id: string
        }
        Returns: undefined
      }
      can_read_week2_channel: {
        Args: { p_channel_id: string }
        Returns: boolean
      }
      claim_week3_ta_email: {
        Args: { p_event_id: string; p_sender: string; p_site_url: string }
        Returns: Json
      }
      vote_week3_contribution_review: {
        Args: {
          p_choice: string
          p_member_id: string
          p_project_id: string
          p_version: number
        }
        Returns: Json
      }
      submit_peer_reviews: {
        Args: { p_items: Json; p_project_id: string; p_reviewer_id: string }
        Returns: number
      }
      confirm_week3_contribution_review: {
        Args: { p_member_id: string; p_project_id: string; p_version: number }
        Returns: Json
      }
      confirm_division_draft: {
        Args: {
          p_comment: string
          p_draft_id: string
          p_expected_updated_at: string
          p_member_id: string
          p_result: string
        }
        Returns: Json
      }
      create_manual_draft: {
        Args: { p_member_id: string; p_project_id: string }
        Returns: Json
      }
      create_project_with_member: {
        Args: {
          p_course: string
          p_display_name: string
          p_final_deadline: string
          p_member_count: number
          p_ta_emails: string[]
          p_team_name: string
          p_title: string
          p_user_id: string
        }
        Returns: Json
      }
      create_week2_channel: {
        Args: {
          p_allow_ai: boolean
          p_is_private: boolean
          p_member_id: string
          p_member_ids: string[]
          p_name: string
          p_project_id: string
        }
        Returns: Json
      }
      create_week3_help: {
        Args: { p_content: string; p_member_id: string; p_task_id: string }
        Returns: Json
      }
      delete_week2_milestone: {
        Args: {
          p_member_id: string
          p_milestone_id: string
          p_project_id: string
        }
        Returns: undefined
      }
      ensure_week2_discussion_channel: {
        Args: {
          p_member_id: string
          p_milestone_id: string
          p_project_id: string
        }
        Returns: Json
      }
      expire_week3_help: { Args: { p_group_id: string }; Returns: Json }
      finish_week3_ta_email: {
        Args: {
          p_error: string
          p_event_id: string
          p_lease_token: string
          p_provider_id: string
          p_success: boolean
        }
        Returns: boolean
      }
      is_member: { Args: { p_project_id: string }; Returns: boolean }
      join_project_by_invite: {
        Args: { p_code: string; p_display_name: string; p_user_id: string }
        Returns: Json
      }
      link_week3_event_draft: {
        Args: {
          p_draft_id: string
          p_event_id: string
          p_expected_version: number
          p_proposal_id: string
        }
        Returns: Json
      }
      list_week2_my_tasks: { Args: Record<PropertyKey, never>; Returns: Json }
      lock_week2_draft: {
        Args: {
          p_draft_id: string
          p_expected_updated_at: string
          p_lock_token: string
          p_member_id: string
        }
        Returns: {
          created_by: string
          id: string
          import_id: string | null
          llm_raw: Json | null
          milestone_id: string | null
          open_questions: NonNullable<Json>
          project_id: string
          source: string
          status: string
          tasks: NonNullable<Json>
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "division_drafts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      merge_week2_extract: {
        Args: {
          p_import_id: string
          p_lock_token: string
          p_member_id: string
          p_open_questions: Json
          p_tasks: Json
        }
        Returns: Json
      }
      mutate_week3_event: {
        Args: {
          p_action: string
          p_choice: string
          p_event_id: string
          p_member_id: string
          p_version: number
        }
        Returns: Json
      }
      open_week2_draft: {
        Args: {
          p_lock_token: string
          p_member_id: string
          p_milestone_id: string
          p_project_id: string
        }
        Returns: Json
      }
      open_week3_contribution_review: {
        Args: { p_project_id: string }
        Returns: Json
      }
      publish_week3_proposals: {
        Args: {
          p_event_id: string
          p_expected_version: number
          p_proposals: Json
        }
        Returns: Json
      }
      respond_week3_help: {
        Args: { p_action: string; p_member_id: string; p_request_id: string }
        Returns: Json
      }
      revise_week2_extract: {
        Args: {
          p_draft_id: string
          p_expected_updated_at: string
          p_import_id: string
          p_lock_token: string
          p_member_id: string
          p_open_questions: Json
          p_tasks: Json
        }
        Returns: Json
      }
      save_week3_contribution_draft: {
        Args: {
          p_draft: Json
          p_expected_version: number
          p_member_id: string
          p_project_id: string
          p_until: string
        }
        Returns: Json
      }
      send_week2_message: {
        Args: {
          p_channel_id: string
          p_content: string
          p_member_id: string
          p_project_id: string
        }
        Returns: Json
      }
      set_task_frequency: {
        Args: {
          p_days: number
          p_member_id: string
          p_task_id: string
          p_time: string
        }
        Returns: Json
      }
      submit_division_draft: {
        Args: {
          p_draft_id: string
          p_expected_final_deadline: string
          p_expected_members: string[]
          p_expected_updated_at: string
          p_member_id: string
        }
        Returns: Json
      }
      submit_week2_checkin: {
        Args: {
          p_kind: string
          p_member_id: string
          p_note?: string
          p_progress: number
          p_request_id?: string
          p_task_id: string
        }
        Returns: Json
      }
      submit_week2_recheck: {
        Args: {
          p_member_id: string
          p_note?: string
          p_parent_id: string
          p_progress: number
          p_request_id?: string
        }
        Returns: Json
      }
      update_division_draft: {
        Args: {
          p_draft_id: string
          p_expected_updated_at: string
          p_member_id: string
          p_open_questions: Json
          p_tasks: Json
        }
        Returns: Json
      }
      update_week2_draft: {
        Args: {
          p_draft_id: string
          p_expected_updated_at: string
          p_lock_token: string
          p_member_id: string
          p_open_questions: Json
          p_tasks: Json
        }
        Returns: Json
      }
      update_week2_milestone: {
        Args: {
          p_end_date: string
          p_member_id: string
          p_milestone_id: string
          p_name: string
          p_project_id: string
          p_start_date: string
        }
        Returns: Json
      }
      week2_milestone_lease: {
        Args: {
          p_action: string
          p_idle_ms?: number
          p_lock_token?: string
          p_member_id: string
          p_milestone_id: string
          p_project_id: string
        }
        Returns: Json
      }
      week2_review_candidates: {
        Args: { p_project_id: string; p_since: string }
        Returns: Json
      }
      week2_routine_period: {
        Args: { p_at: string; p_task_id: string }
        Returns: string
      }
      week2_time_travel: {
        Args: { p_member_id: string; p_minutes: number; p_project_id: string }
        Returns: Json
      }
      week3_contribution_counts: {
        Args: { p_project_id: string }
        Returns: Json
      }
      week3_coordinate_help: {
        Args: { p_at: string; p_group_id: string }
        Returns: {
          asked_at: string
          closed_at: string | null
          content: string
          event_id: string | null
          id: string
          project_id: string
          requester_id: string
          status: string
          task_id: string
        }
        SetofOptions: {
          from: "*"
          to: "help_request_groups"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      week3_deadline_check_at: { Args: { p_task_id: string }; Returns: string }
      week3_event_channel: { Args: { p_event_id: string }; Returns: string }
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
